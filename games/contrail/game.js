// Contrail: an arcade jet-combat roguelite. You fly contracts for a mercenary outfit across
// three theatres: pick a contract from the board, fly it, get paid, refit, and push on to
// each theatre's boss. A run starts with credits for a better airframe or the basic one and
// upgrades; getting shot down ends it. Uses three.js (games/_shared/vendor, MIT).
WorkGames.registerGame('contrail', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await Promise.all([kit.css('games/contrail/style.css'), kit.script('games/_shared/vendor/three.min.js')]);
    if (signal.aborted) return null;
    const THREE = window.THREE;
    const DEBUG = /[?&]debug\b/.test(location.search);

    // ================================================================ tuning
    const ARENA = 9000; // half-size of the operation area (m)
    const CEILING = 5200;
    const DT = 1 / 60; // fixed simulation step
    const BULLET_SPEED = 1150;
    const GUN_RATE = 22; // rounds per second
    const GUN_DMG = 4.5;
    const MISSILE = { range: 3000, cone: 0.5, lockTime: 0.35, dmg: 100, speed: 560, turn: 1.4, life: 6.5, reload: 1.6 };
    const ENEMY_MISSILE = { speed: 470, turn: 0.8, dmg: 38, life: 7.5, range: 2700 };
    const EVADE_RANGE = 1000; // see the missile's `evade`
    const MISSILE_HIT_CAP = 0.55; // of an enemy aircraft's hull, per missile: always two to kill
    const ALLY_MISSILE_TURN = 1.35; // wingmen's missiles keep the old, sharper tracking
    const SAM_MISSILE = { speed: 430, turn: 0.85, dmg: 38, life: 9, range: 4300 };
    const FLARE_RECHARGE = 9;
    // Enemy pilots, tuned for people rather than the test autopilot. Round 3 made the fighters
    // harder again (quicker locks and shots, longer bursts, more of them on you, harder-hitting
    // missiles and guns) without touching missile tracking, SAMs or flak.
    const FOE = {
      lock: 1.4, // seconds on target before a fighter's missile is away (wingmen: 1.1)
      missileCd: 1.15, // multiplier on each type's missile cooldown
      firstShot: 6, // no missiles for 6-12 s after spawning
      breakOff: 0.3, // chance to break away after firing at you
      onPlayer: 3, // fighters attacking you at once (one more in Act III); the rest hold off
      holdOff: 2600, // how far out the others circle
      burst: 12, // rounds per gun burst, then a 2-4.5 s pause
      gunDmg: 1.7, // per round
      turn: [0.8, 0.3], // turn rate × (a + b × skill)
      evade: [0.1, 0.6], // chance to break from a missile: a + b × skill
      samCd: 1.3, // multiplier on SAM reloads
      flakCd: [1.2, 0.8], // seconds between flak shells: a + up to b
    };
    const OUT_OF_AREA_TIME = 10;

    // ================================================================ data
    // Two manufacturers sell airframes, parts and special weapons. A run signs with one of them
    // and can only buy from it. Korvan's jets are cheap and tough and its parts dear; Lyrae's jets
    // are dear, fast and agile and its parts cheap. Both lines cover the same roles.
    const FACTIONS = {
      korvan: {
        name: 'Korvan Ordnance',
        short: 'Korvan',
        motto: 'heavy metal for hard contracts',
        upgradeCost: 1.5,
        traits: ['Cheap airframes, expensive parts', 'Big hulls and deep magazines', 'Slower to turn', 'Ordnance: rockets, cluster bombs, heavy missiles, flak'],
        hud: '#ffa24a',
        ink: 0xff6a13,
      },
      lyrae: {
        name: 'Lyrae Aerodynamics',
        short: 'Lyrae',
        motto: 'precision at altitude',
        upgradeCost: 0.8,
        traits: ['Expensive airframes, cheap parts', 'Fast and agile, light hulls', 'Fewer missiles', 'Systems: railgun, EMP, drones, stealth field'],
        hud: '#6ff2df',
        ink: 0x14c8b4,
      },
    };
    // Each manufacturer's mark, drawn in a 100-unit box as SVG path data (filled, even-odd), so the
    // same shapes serve the menus (inline SVG), the HUD (canvas) and the wing decals.
    const MARKS = {
      // Korvan: a bar and a forward chevron, a K that points the way.
      korvan: ['M8 10H30V90H8Z', 'M40 10H62L92 50L62 90H40L70 50Z'],
      // Lyrae: the Lyre's parallelogram with its bright star, Vega, above.
      lyrae: ['M34 42H92L66 94H8Z M40.2 52H75.8L59.8 84H24.2Z', 'M24 2L29 15L42 20L29 25L24 38L19 25L6 20L19 15Z'],
      // Contrail itself: a climbing trail of three bars.
      contrail: ['M6 78H46L54 62H14Z', 'M30 54H70L78 38H38Z', 'M54 30H94L100 18H60Z'],
    };
    function drawMark(g, id, color) {
      g.fillStyle = color;
      for (const d of MARKS[id]) g.fill(new Path2D(d), 'evenodd');
    }
    // tier 0 is free, tier 1 is the one affordable from the starting credits, the rest are bought mid-run.
    const AIRFRAMES = {
      mallet: { faction: 'korvan', tier: 0, name: 'Mallet', role: 'All-rounder', hp: 120, speed: 0.95, turn: 0.92, missiles: 70, special: 'rockets', color: 0x6b6f73, accent: 0xff7a1a, corner: 740, price: 0, text: 'Korvan’s workhorse. Shrugs off hits and carries rocket pods for anything on the ground.' },
      anvil: { faction: 'korvan', tier: 1, name: 'Anvil', role: 'Striker', hp: 160, speed: 0.9, turn: 0.84, missiles: 80, special: 'cluster', color: 0x7d8466, accent: 0xffb000, corner: 780, price: 3000, text: 'Armoured ground attacker. Cluster bombs carpet a whole site in one pass.' },
      mastiff: { faction: 'korvan', tier: 2, name: 'Mastiff', role: 'Brawler', hp: 175, speed: 0.98, turn: 1.08, missiles: 76, special: 'salvo', gun: 1.5, color: 0x4b4f55, accent: 0xff5a1f, corner: 680, price: 19000, text: 'A flying gun turret: heavy cannon, thick armour and a four-target Salvo.' },
      ram: { faction: 'korvan', tier: 2, name: 'Ram', role: 'Interceptor', hp: 130, speed: 1.17, turn: 0.88, missiles: 72, special: 'sledge', color: 0x8a8f96, accent: 0xff8c00, corner: 980, price: 21000, text: 'Twin engines and not much else. Runs bombers down and hits them with heavy missiles.' },
      bulwark: { faction: 'korvan', tier: 2, name: 'Bulwark', role: 'Arsenal', hp: 220, speed: 0.88, turn: 0.82, missiles: 110, special: 'flak', color: 0x5d6150, accent: 0xffc14d, corner: 760, price: 23000, text: 'A missile truck with a flak screen that swats incoming missiles out of the air.' },
      colossus: { faction: 'korvan', tier: 3, name: 'Colossus', role: 'Flagship', hp: 230, speed: 1.08, turn: 1.04, missiles: 104, special: 'barrage', gun: 1.3, color: 0x2c2e33, accent: 0xff6a13, corner: 820, price: 37000, text: 'Korvan’s finest. Fast for its size, armoured like a bunker, and its Barrage locks six targets.' },
      wren: { faction: 'lyrae', tier: 0, name: 'Wren', role: 'All-rounder', hp: 90, speed: 1.02, turn: 1.05, missiles: 56, special: 'swarm', color: 0xdfe6ea, accent: 0x14c8b4, corner: 750, price: 0, text: 'Lyrae’s trainer. Light and forgiving; its Swarm locks four targets at once.' },
      shrike: { faction: 'lyrae', tier: 1, name: 'Shrike', role: 'Dogfighter', hp: 85, speed: 1.06, turn: 1.3, missiles: 56, special: 'fang', color: 0xc8d3dc, accent: 0x2ee6a6, corner: 640, price: 6500, text: 'Turns tighter than anything. Fang missiles are hard to shake.' },
      squall: { faction: 'lyrae', tier: 2, name: 'Squall', role: 'Striker', hp: 100, speed: 1.04, turn: 1.1, missiles: 56, special: 'rail', color: 0xb7c3cc, accent: 0x22b8cf, corner: 780, price: 22000, text: 'Lyrae’s ground attacker. Its railgun punches straight through armour and ships.' },
      gale: { faction: 'lyrae', tier: 2, name: 'Gale', role: 'Interceptor', hp: 80, speed: 1.22, turn: 1.0, missiles: 52, special: 'lance', color: 0xe8eef2, accent: 0x00a6c8, corner: 980, price: 25000, text: 'The fastest airframe. The Lance hits hard from five kilometres.' },
      nightjar: { faction: 'lyrae', tier: 2, name: 'Nightjar', role: 'Stealth', hp: 95, speed: 1.12, turn: 1.18, missiles: 60, special: 'cloak', stealth: true, color: 0x2f3a44, accent: 0x5ef2e0, corner: 820, price: 28000, text: 'Enemies take twice as long to lock on, and its stealth field hides it completely.' },
      vega: { faction: 'lyrae', tier: 3, name: 'Vega', role: 'Flagship', hp: 120, speed: 1.2, turn: 1.28, missiles: 64, special: 'drones', stealth: true, color: 0xf2f5f7, accent: 0x00c2a8, corner: 860, price: 38500, text: 'Lyrae’s finest. Fast, agile, hard to lock, and it flies with a pair of attack drones.' },
    };
    const SPECIALS = {
      // Korvan: ordnance.
      rockets: { faction: 'korvan', name: 'Rocket pods', short: 'RKT', ammo: 60, rockets: true, dmg: 75, blast: 50, price: 350, text: 'Salvos of three unguided rockets. Good against ground targets.' },
      cluster: { faction: 'korvan', name: 'Cluster bombs', short: 'CLU', ammo: 16, bomb: true, cluster: 8, dmg: 120, blast: 55, price: 450, text: 'Bursts over the target into eight bomblets. Drop them on the impact marker.' },
      salvo: { faction: 'korvan', name: 'Salvo', short: 'SLV', ammo: 20, locks: 4, range: 3000, cone: 0.8, lockTime: 0.4, dmg: 100, speed: 540, turn: 1.45, price: 500, text: 'Locks up to four targets, then fires one missile at each.' },
      sledge: { faction: 'korvan', name: 'Heavy missiles', short: 'HVY', ammo: 10, locks: 1, range: 3600, cone: 0.45, lockTime: 0.8, dmg: 260, blast: 90, speed: 500, turn: 1.15, price: 550, text: 'Slow, but the warhead wrecks anything within 90 m of the hit.' },
      flak: { faction: 'korvan', name: 'Flak screen', short: 'FLK', ammo: 6, screen: 450, dmg: 70, price: 600, text: 'A ring of flak around you: destroys incoming missiles and peppers nearby fighters.' },
      barrage: { faction: 'korvan', name: 'Barrage', short: 'BRG', ammo: 30, locks: 6, range: 3400, cone: 0.9, lockTime: 0.3, dmg: 120, speed: 560, turn: 1.5, price: 900, text: 'Locks up to six targets at once, with heavier warheads.' },
      // Lyrae: systems.
      swarm: { faction: 'lyrae', name: 'Swarm', short: 'SWM', ammo: 16, locks: 4, range: 3200, cone: 0.85, lockTime: 0.3, dmg: 100, speed: 560, turn: 1.5, price: 450, text: 'Locks up to four targets, then fires one missile at each.' },
      fang: { faction: 'lyrae', name: 'Fang', short: 'FNG', ammo: 20, locks: 1, range: 1900, cone: 1.2, lockTime: 0.15, dmg: 125, speed: 620, turn: 4.4, price: 500, text: 'Short range and extremely agile. Rarely misses up close.' },
      lance: { faction: 'lyrae', name: 'Lance', short: 'LNC', ammo: 12, locks: 1, range: 5200, cone: 0.32, lockTime: 1.0, dmg: 200, speed: 950, turn: 1.0, price: 500, text: 'Long range, very fast and hard-hitting, but turns poorly.' },
      rail: { faction: 'lyrae', name: 'Railgun', short: 'RLG', ammo: 10, rail: 6000, dmg: 190, price: 650, text: 'An instant slug down the nose that passes through everything in line. No lock needed.' },
      emp: { faction: 'lyrae', name: 'EMP burst', short: 'EMP', ammo: 4, emp: 1600, stun: 5, dmg: 30, price: 650, text: 'Kills the guidance of every missile within 1.6 km and silences enemy weapons for five seconds.' },
      drones: { faction: 'lyrae', name: 'Drones', short: 'DRN', ammo: 3, drones: 2, life: 30, price: 700, text: 'Launches two attack drones that fight beside you for 30 seconds.' },
      cloak: { faction: 'lyrae', name: 'Stealth field', short: 'STL', ammo: 3, cloak: 8, price: 700, text: 'Eight seconds unseen: enemy locks break, missiles lose you and nothing new can lock on.' },
    };
    // Saves from before the manufacturers: their airframes and specials map onto the new lines.
    const OLD_SPECIALS = { hammer: 'cluster', swarm6: 'swarm' };
    const AIR = {
      kite: { name: 'Kite', hp: 80, speed: 240, turn: 1.15, bounty: 120, missileCd: 10, scale: 1, color: 0x5c636e, accent: 0xd64545 },
      talon: { name: 'Talon', hp: 140, speed: 235, turn: 1.0, bounty: 180, missileCd: 7.5, scale: 1.18, color: 0x4d5562, accent: 0xe07a2f },
      whale: { name: 'Whale', hp: 320, speed: 165, turn: 0.32, bounty: 260, bomber: true, scale: 2.3, color: 0x59606b, accent: 0xd64545 },
      ace: { name: 'Ace', hp: 300, speed: 272, turn: 1.45, bounty: 600, missileCd: 5.5, flares: 3, scale: 1.05, color: 0x1f2228, accent: 0xff2d55 },
      wing: { name: 'Wingman', hp: 140, speed: 255, turn: 1.3, missileCd: 6, scale: 1, color: 0xaab4c0, accent: 0x4cc9f0 },
      drone: { name: 'Drone', hp: 45, speed: 285, turn: 1.6, missileCd: 5, scale: 0.55, color: 0xdfe6ea, accent: 0x14c8b4 },
      courier: { name: 'Courier', hp: 700, speed: 120, turn: 0.35, scale: 2.4, bomber: true, color: 0xd8dee6, accent: 0x46d369 },
    };
    const GROUND = {
      sam: { name: 'SAM site', hp: 160, bounty: 200, radius: 18 },
      aa: { name: 'Flak gun', hp: 110, bounty: 140, radius: 14 },
      radar: { name: 'Radar', hp: 100, bounty: 160, radius: 18 },
      depot: { name: 'Fuel depot', hp: 90, bounty: 110, radius: 22 },
      corvette: { name: 'Corvette', hp: 450, bounty: 400, radius: 42, ship: true },
      freighter: { name: 'Freighter', hp: 320, bounty: 260, radius: 48, ship: true },
    };
    // Upgrades: each is bought once and makes a big difference, and costs about a sortie's pay
    // or more, so you can rarely afford two at once (see modPrice).
    const MODS = [
      { id: 'warhead', name: 'Shaped warheads', text: 'Missiles and specials deal 50% more damage. Aircraft still take two missiles.', rarity: 1 },
      { id: 'seeker', name: 'Sharper seekers', text: 'Missiles turn 50% tighter.', rarity: 1 },
      { id: 'quicklock', name: 'Fast lock', text: 'Lock on twice as fast.', rarity: 1 },
      { id: 'reach', name: 'Long-range radar', text: 'Lock range +40%.', rarity: 1 },
      { id: 'racks', name: 'Extra racks', text: '+75% missiles each sortie.', rarity: 1 },
      { id: 'reload', name: 'Twin feeders', text: 'Missiles reload twice as fast.', rarity: 1 },
      { id: 'plating', name: 'Armour plating', text: '+50 maximum hull, and repairs 50 now.', rarity: 1 },
      { id: 'cannon', name: 'Heavy cannon', text: 'The gun deals double damage.', rarity: 1 },
      { id: 'burner', name: 'Afterburner tune', text: 'Afterburner top speed +15%, and it pulls much harder.', rarity: 1 },
      { id: 'flarepod', name: 'Flare pod', text: '+2 flare charges.', rarity: 1 },
      { id: 'stock', name: 'Special stock', text: 'Double the special weapon ammo.', rarity: 1 },
      { id: 'salvage', name: 'Salvage rights', text: '+40% credits from contracts and kills.', rarity: 2 },
      { id: 'jammer', name: 'Jammer', text: 'Enemies take twice as long to lock on to you.', rarity: 2 },
      { id: 'repair', name: 'Field repair', text: 'Repairs 2 hull a second after 4 seconds without damage.', rarity: 2 },
      { id: 'wingtrain', name: 'Wing training', text: 'Wingmen get double hull and fire twice as often.', rarity: 2 },
    ];
    const MOD = Object.fromEntries(MODS.map((m) => [m.id, m]));
    const THEATRES = [
      { name: 'The Saltglass Isles', sky: [0x1d56b0, 0xaed3f0], fog: 0xaed3f0, fogNear: 2500, fogFar: 11000, sun: 0xfff1d6, sunDir: [0.4, 0.8, 0.3], sea: 0x1f5f8b, shallow: 0x46b4b4, land: ['#d9c98f', '#6f9a4e', '#4f7a3a', '#8a8576', '#e8ecef'], tree: 0x2f5a2c, hemi: 0.9 },
      { name: 'The Cinder Coast', sky: [0x2a2d6e, 0xf09c55], fog: 0xe39a68, fogNear: 2200, fogFar: 10000, sun: 0xffc38a, sunDir: [-0.6, 0.35, 0.5], sea: 0x2b4a63, shallow: 0x5a9a90, land: ['#cfa978', '#8c7a4a', '#6d5b3a', '#6f625a', '#d9cfc6'], tree: 0x55592c, hemi: 0.75 },
      { name: 'The Stormwall', sky: [0x1b2433, 0x71839a], fog: 0x71839a, fogNear: 1600, fogFar: 8000, sun: 0xd6e2f0, sunDir: [0.2, 0.7, -0.5], flare: 0.35, sea: 0x22384a, shallow: 0x46767a, land: ['#a8a48e', '#5d7050', '#46573e', '#6d6c68', '#dfe4e8'], tree: 0x26402e, hemi: 0.65 },
    ];
    const CONTRACTS = {
      sweep: { name: 'Air superiority', base: 900, text: 'Clear the sky over the area. Every enemy fighter must go down.' },
      intercept: { name: 'Intercept', base: 1100, text: 'Bombers are heading for the harbour. Shoot every one down before it gets there.' },
      strike: { name: 'Strike', base: 1000, text: 'Destroy the marked radar and fuel sites. SAMs and flak defend them.' },
      escort: { name: 'Escort', base: 1200, text: 'A courier plane is crossing the area. Keep it alive until it reaches the far side.' },
      shipping: { name: 'Anti-shipping', base: 1100, text: 'Sink the freighters. Corvettes escort them with flak and missiles.' },
      bounty: { name: 'Bounty', base: 1500, text: 'A named enemy ace is flying with an escort. Aces dodge missiles fired head-on: get on their tail.' },
      leviathan: { name: 'Leviathan', base: 2600, boss: true, text: 'The Combine’s flying fortress. Knock out all four engines. Its flak turrets punish anyone who lingers close.' },
      bastion: { name: 'Bastion', base: 3000, boss: true, text: 'A missile battleship. Destroy its four launchers to expose the bridge, then sink it.' },
      wraith: { name: 'Wraith', base: 4000, boss: true, text: 'The Combine’s best pilot and two wingmen. They flare, they dodge head-on shots, and they call for help.' },
    };
    const BOSS_OF = ['leviathan', 'bastion', 'wraith'];
    const ACE_NAMES = ['Halcyon', 'Mordant', 'Sable', 'Vesper', 'Cinder', 'Thorn', 'Gallows', 'Pike', 'Quill', 'Rook'];
    const WING_NAMES = ['Bishop', 'Lark', 'Tern', 'Moth', 'Ash', 'Reed', 'Fable', 'Sorrel'];
    const STEPS_PER_ACT = 8; // seven contracts, then the boss
    // A run starts with enough to buy any airframe outright, or to fly the Wren with two upgrades.
    const START_CREDITS = 6500;

    // ================================================================ lettering
    // Contrail's own display type: a modular lower-case alphabet (text is set in lower case; there
    // are no capitals), drawn as strokes on a grid. x-height 5, ascenders 8, descenders -3,
    // figures 7 high and all 4 wide. Bowls are square with one corner cut. The same glyphs set
    // headings, buttons and figures in the menus (inline SVG) and all HUD lettering (canvas).
    const VT = (() => {
      const SRC = {
        a: '0,5 4,5 4,0 1,0 0,1 0,2.5 4,2.5', b: '0,8 0,0 4,0 4,4 3,5 0,5', c: '4,5 1,5 0,4 0,0 4,0', d: '4,8 4,0 0,0 0,4 1,5 4,5',
        e: '0,2.5 4,2.5 4,5 1,5 0,4 0,0 4,0', f: '1,0 1,7 2,8 4,8|0,5 3,5', g: '4,0 0,0 0,4 1,5 4,5 4,-2 3,-3 0,-3', h: '0,8 0,0|0,5 3,5 4,4 4,0',
        i: '0,0 0,5|0,6.6 0,7.6', j: '1,5 1,-2 0,-3|1,6.6 1,7.6', k: '0,8 0,0|0,2.5 1.6,2.5 4,5|1.6,2.5 4,0', l: '0,8 0,1 1,0',
        m: '0,0 0,5 5,5 6,4 6,0|3,5 3,0', n: '0,0 0,5 3,5 4,4 4,0', o: '0,0 0,4 1,5 4,5 4,0 0,0', p: '0,-3 0,5 3,5 4,4 4,0 0,0',
        q: '4,-3 4,5 1,5 0,4 0,0 4,0', r: '0,0 0,5|0,3.6 1.4,5 3.4,5', s: '4,5 1,5 0,4 0,2.5 4,2.5 4,1 3,0 0,0', t: '1,8 1,1 2,0 3,0|0,5 3,5',
        u: '0,5 0,1 1,0 4,0 4,5', v: '0,5 2,0 4,5', w: '0,5 1.5,0 3,4 4.5,0 6,5', x: '0,5 4,0|0,0 4,5',
        y: '0,5 0,1 1,0 4,0|4,5 4,-2 3,-3 0,-3', z: '0,5 4,5 0,0 4,0',
        0: '0,0 0,6 1,7 4,7 4,0 0,0', 1: '1,6 2,7 2,0@4', 2: '0,7 4,7 4,4 0,4 0,0 4,0', 3: '0,7 3,7 4,6 4,0 0,0|1.5,3.5 4,3.5',
        4: '0,7 0,3 4,3|3,6 3,0', 5: '4,7 0,7 0,4 4,4 4,0 0,0', 6: '4,7 1,7 0,6 0,0 4,0 4,4 0,4', 7: '0,7 4,7 4,6 1.5,0',
        8: '0,0 0,6 1,7 4,7 4,0 0,0|0,3.5 4,3.5', 9: '4,3 0,3 0,6 1,7 4,7 4,0 0,0',
        '.': '0,0 0,0.8', ',': '0.6,0.8 0.6,0 0,-1.2', ':': '0,0 0,0.8|0,4 0,4.8', ';': '0.6,4 0.6,4.8|0.6,0.8 0.6,0 0,-1.2',
        "'": '0,8 0,6', '"': '0,8 0,6|1.3,8 1.3,6', '-': '0,2.5 2.6,2.5', '–': '0,2.5 4,2.5', '—': '0,2.5 6,2.5',
        '/': '0,-1 3,8', '(': '1.5,8 0.5,7 0.5,-2 1.5,-3', ')': '0,8 1,7 1,-2 0,-3', '[': '1.5,8 0,8 0,-3 1.5,-3', ']': '0,8 1.5,8 1.5,-3 0,-3',
        '%': '0,0 4,7|0,6 0,7|4,0 4,1', '+': '0,3 4,3|2,1 2,5', '×': '0.5,1.5 3.5,4.5|0.5,4.5 3.5,1.5', '·': '0,3 0,3.8',
        '?': '0,7 4,7 4,4 2,3 2,2|2,0 2,0.8', '!': '0,2 0,7|0,0 0,0.8', '&': '4,0 0,4.6 0,7 2.4,7 2.4,5 0,2.6 0,0 2.6,0 4,1.6',
        '#': '1,0 1.6,7|3,0 3.6,7|0,2.4 4.6,2.4|0,4.6 4.6,4.6', '…': '0,0 0,0.8|2,0 2,0.8|4,0 4,0.8', '<': '4,5 0,2.5 4,0', '>': '0,5 4,2.5 0,0',
        '=': '0,2 4,2|0,4 4,4', '°': '0,6 0,8 1.6,8 1.6,6 0,6', '▶': '0,0 0,5 3,2.5 0,0|0.8,1 0.8,4', '↑': '2,0 2,7|0,5 2,7 4,5',
        '↓': '2,7 2,0|0,2 2,0 4,2', '→': '0,3 6,3|4,5 6,3 4,1', '←': '6,3 0,3|2,5 0,3 2,1', '★': '2,7 2,0|0,3.5 4,3.5|0.6,5.6 3.4,1.4|0.6,1.4 3.4,5.6',
      };
      const ALIAS = { '’': "'", '‘': "'", '“': '"', '”': '"', '−': '-', '•': '·', '✕': '×', ' ': ' ' };
      const GAP = 1.7;
      const SPACE = 3.2;
      const glyphs = {};
      for (const [ch, src] of Object.entries(SRC)) {
        const [body, fixed] = src.split('@');
        const lines = body.split('|').map((l) => l.trim().split(/\s+/).map((pt) => pt.split(',').map(Number)));
        glyphs[ch] = { lines, w: fixed ? +fixed : Math.max(...lines.flat().map((pt) => pt[0])) };
      }
      const cache = new Map();
      /** Strokes for a string: polylines in glyph units, x from 0, y up from the baseline. */
      function layout(text) {
        const str = String(text);
        let hit = cache.get(str);
        if (hit) return hit;
        const norm = str.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
        const lines = [];
        let x = 0;
        let last = 0;
        for (const raw of norm) {
          const ch = ALIAS[raw] || raw;
          if (ch === ' ') {
            x += SPACE;
            continue;
          }
          const g = glyphs[ch] || glyphs['·'];
          for (const line of g.lines) lines.push(line.map(([px, py]) => [px + x, py]));
          last = x + g.w;
          x = last + GAP;
        }
        hit = { lines, w: last };
        if (cache.size > 1500) cache.clear();
        cache.set(str, hit);
        return hit;
      }
      const d = (text) =>
        layout(text)
          .lines.map((line) => `M${line.map(([x, y]) => `${+x.toFixed(2)} ${+(-y).toFixed(2)}`).join('L')}`)
          .join('');
      const paths = new Map();
      /** A canvas path for a string at `u` pixels a unit, origin at the left end of the baseline. */
      function path(text, u) {
        const key = `${u}|${text}`;
        let p = paths.get(key);
        if (!p) {
          p = new Path2D();
          for (const line of layout(text).lines) line.forEach(([x, y], i) => (i ? p.lineTo(x * u, -y * u) : p.moveTo(x * u, -y * u)));
          if (paths.size > 600) paths.clear();
          paths.set(key, p);
        }
        return p;
      }
      // Inline SVG: 0.12em a unit, so the x-height is 0.6em; the box runs from the descender to
      // above the ascender and sits on the text baseline.
      const NS = 'http://www.w3.org/2000/svg';
      const PAD = 0.9;
      function svg(text) {
        const { w } = layout(text);
        const el = document.createElementNS(NS, 'svg');
        el.setAttribute('class', 'vt');
        el.setAttribute('aria-hidden', 'true');
        el.setAttribute('focusable', 'false');
        el.setAttribute('viewBox', `${-PAD} -8.7 ${(w + PAD * 2).toFixed(2)} 12`);
        el.style.width = `${((w + PAD * 2) * 0.12).toFixed(3)}em`;
        const pth = document.createElementNS(NS, 'path');
        pth.setAttribute('d', d(text));
        el.append(pth);
        return el;
      }
      // Elements whose text is set in it: headings, kickers, buttons, figures, labels.
      // Small labels stay in a monospaced caption face; body copy stays in the system sans.
      const SELECTOR = [
        '.kit-kicker', '.kit-title', '.kit-overlay .btn', '.kit-seg__btn', '.kit-stat dd', '.kit-hud__value', '.kit-toast',
        '.ct-kicker', '.ct-title', '.ct-h3', '.ct-h4', '.ct-stat dd', '.ct-step', '.ct-card__top strong', '.ct-card__pay',
        '.ct .btn', '.ct-pickcard strong', '.ct-pickcard em', '.ct-price', '.ct-chip', '.ct-vt',
      ].join(',');
      /** Sets an element's own text in the lettering; child elements (a mark, say) are left alone. */
      function setEl(el) {
        for (const node of [...el.childNodes]) {
          if (node.nodeType !== 3) continue;
          const text = node.nodeValue.replace(/\s+/g, ' ').trim();
          if (!text) continue;
          const sr = document.createElement('span');
          sr.className = 'vt-sr';
          sr.textContent = node.nodeValue;
          node.replaceWith(svg(text), sr);
          el.classList.add('has-vt');
        }
      }
      function typeset(node) {
        if (node.nodeType === 3) {
          const p = node.parentElement;
          if (p && p.matches(SELECTOR)) setEl(p);
          return;
        }
        if (node.nodeType !== 1) return;
        if (node.matches(SELECTOR)) setEl(node);
        for (const el of node.querySelectorAll(SELECTOR)) setEl(el);
      }
      return { layout, path, svg, typeset, SELECTOR };
    })();

    // ================================================================ helpers
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    const lerp = (a, b, t) => a + (b - a) * t;
    const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
    const UP = V(0, 1, 0);
    function rng(seed) {
      let a = seed >>> 0;
      return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
    const pick = (r, list) => list[Math.floor(r() * list.length)];
    const fmt = (n) => Math.round(n).toLocaleString('en-GB');

    // ================================================================ state
    let prefs = { pitch: 'flight', sound: 'off', quality: 'high', mouse: 'med', filter: 'on', lines: 360, shake: 'full', ...storage.get('prefs', {}) };
    if (!['off', 'low', 'full'].includes(prefs.shake)) prefs.shake = 'full';
    if (!['low', 'med', 'high'].includes(prefs.mouse)) prefs.mouse = 'med'; // 'off' meant no mouse roll; the mouse now flies the jet
    let meta = { runs: 0, wins: 0, bestEarned: 0, bestAct: 0, ...storage.get('meta', {}) };
    delete meta.rep; // reputation and its unlocks are gone: airframes are bought with credits now
    delete meta.unlocked;
    let run = storage.get('run', null); // the run in progress, saved between sorties
    // A run saved before the manufacturers: keep its airframe if it still exists (the old Anvil
    // and the Lyrae birds do), otherwise move it to the free jet of the nearest line.
    if (run) {
      if (!AIRFRAMES[run.airframe]) run.airframe = 'wren';
      run.faction = AIRFRAMES[run.airframe].faction;
      run.special = OLD_SPECIALS[run.special] || run.special;
      if (!SPECIALS[run.special] || SPECIALS[run.special].faction !== run.faction) run.special = AIRFRAMES[run.airframe].special;
    }
    let state = 'menu'; // menu | base | brief | flying | paused | over
    let sortie = null; // the sortie being flown

    // ================================================================ DOM
    const app = h('div', { class: 'ct' });
    const canvas = h('canvas', { class: 'ct-canvas' });
    const hudCanvas = h('canvas', { class: 'ct-hud' });
    const damageEl = h('div', { class: 'ct-damage' });
    const baseEl = h('div', { class: 'ct-base', hidden: true });
    app.append(canvas, damageEl, hudCanvas, baseEl);
    root.append(app);
    const hud = kit.hud(root, [
      { id: 'credits', label: 'Credits', value: '0' },
      { id: 'kills', label: 'Kills', value: '0' },
      { id: 'time', label: 'Time', value: '0:00' },
    ]);
    hud.el.hidden = true;
    const overlay = kit.overlay(root);
    const hg = hudCanvas.getContext('2d');

    // ================================================================ branding
    // Three houses dress the menus: Contrail itself until you sign with a manufacturer, then
    // that manufacturer for the rest of the run. .ct carries data-house; the overlay, HUD and
    // toast follow it as siblings in CSS, and any element with its own data-house (a picker
    // column, a lockup) shows that house whatever is around it.
    const HOUSES = {
      contrail: { name: 'Contrail', words: ['contrail', 'air contracts'], motto: 'fly for the highest bidder', code: 'ct' },
      korvan: { name: FACTIONS.korvan.name, words: ['korvan', 'ordnance'], motto: FACTIONS.korvan.motto, code: 'kv' },
      lyrae: { name: FACTIONS.lyrae.name, words: ['lyrae', 'aerodynamics'], motto: FACTIONS.lyrae.motto, code: 'ly' },
    };
    const HUD_COLOURS = {
      contrail: ['#9fe9ff', '#ffc44d', '159,233,255', '#d8f4ff'],
      korvan: [FACTIONS.korvan.hud, '#fff27a', '255,162,74', '#ffe9cf'],
      lyrae: [FACTIONS.lyrae.hud, '#ffc44d', '111,242,223', '#d4fbf5'],
    };
    const SVG_NS = 'http://www.w3.org/2000/svg';
    function markSvg(id, cls = 'ct-mark') {
      const el = document.createElementNS(SVG_NS, 'svg');
      el.setAttribute('class', cls);
      el.setAttribute('viewBox', '0 0 100 100');
      el.setAttribute('aria-hidden', 'true');
      el.setAttribute('focusable', 'false');
      for (const d of MARKS[id]) {
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', d);
        path.setAttribute('fill-rule', 'evenodd');
        el.append(path);
      }
      return el;
    }
    /** A manufacturer's lockup: the mark in its colour block, the two-line wordmark and, optionally, the motto. */
    function lockup(id, { size = 'md', motto = true } = {}) {
      const house = HOUSES[id];
      return h(
        'div',
        { class: `ct-lockup ct-lockup--${size}`, 'data-house': id, role: 'img', 'aria-label': house.name },
        h('span', { class: 'ct-lockup__mark' }, markSvg(id)),
        h(
          'span',
          { class: 'ct-lockup__words' },
          h('span', { class: 'ct-lockup__name ct-vt' }, house.words[0]),
          h('span', { class: 'ct-lockup__sub ct-vt' }, house.words[1]),
          motto ? h('span', { class: 'ct-lockup__motto' }, house.motto) : null,
        ),
      );
    }
    let house = 'contrail';
    function setHouse(id) {
      house = HOUSES[id] ? id : 'contrail';
      app.dataset.house = house;
      [HUD_MAIN, HUD_AMBER, HUD_RGB, HUD_RADIO] = HUD_COLOURS[house];
    }
    // Headings, buttons and figures are set in Contrail's own lettering as they appear.
    const lettering = new MutationObserver((list) => {
      for (const m of list) for (const node of m.addedNodes) VT.typeset(node);
    });
    lettering.observe(root, { childList: true, subtree: true });
    signal.addEventListener('abort', () => lettering.disconnect());
    // The kit HUD's readouts are rewritten every frame; only pass on real changes.
    const hudShown = {};
    function hudSet(id, value) {
      const v = String(value);
      if (hudShown[id] === v) return;
      hudShown[id] = v;
      hud.set(id, v);
    }

    // Loading screens: a brand sheet over the view while a theatre is built. The screen paints
    // first (two frames), then the work runs, then it stays up for at least `min` ms in all.
    const loadEl = h('div', { class: 'ct-load', hidden: true, role: 'status', 'aria-live': 'polite' });
    app.append(loadEl);
    let loadTimer = 0;
    function brandSheet(id, rows, extra) {
      const hs = HOUSES[id];
      const variant = (cls, caption) => h('figure', { class: `ct-variant ${cls}` }, h('span', { class: 'ct-variant__tile' }, markSvg(id)), h('figcaption', {}, caption));
      return h(
        'div',
        { class: 'ct-sheet', 'data-house': id },
        h('div', { class: 'ct-sheet__hero' }, markSvg(id, 'ct-mark ct-sheet__mark'), h('span', { class: 'ct-sheet__code' }, `${hs.code}-${String(rows.code || '00').padStart(2, '0')}`)),
        h(
          'div',
          { class: 'ct-sheet__body' },
          lockup(id, { size: 'xl' }),
          h('dl', { class: 'ct-sheet__rows' }, rows.list.map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', { class: 'ct-vt' }, b)))),
          extra || null,
          h('div', { class: 'ct-sheet__bar' }, h('span', { class: 'ct-sheet__fill' })),
          h('p', { class: 'ct-sheet__status' }, rows.status || 'loading'),
        ),
        h(
          'div',
          { class: 'ct-sheet__variants' },
          variant('is-primary', 'primary'),
          variant('is-mono', 'mono'),
          variant('is-reversed', 'reversed'),
          variant('is-small', '16 px'),
        ),
      );
    }
    /** Shows `sheet`, runs `work` once it has painted, then calls `done` after at least `min` ms. */
    function loading(sheet, min, work, done) {
      clearTimeout(loadTimer);
      loadEl.replaceChildren(sheet);
      loadEl.dataset.house = sheet.dataset.house || house;
      loadEl.style.setProperty('--load-ms', `${min}ms`);
      loadEl.hidden = false;
      overlay.hide();
      state = 'loading';
      const t0 = performance.now();
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (signal.aborted || state !== 'loading') return;
          work();
          loadTimer = setTimeout(() => {
            if (signal.aborted || state !== 'loading') return;
            hideLoad();
            done();
          }, Math.max(0, min - (performance.now() - t0)));
        }),
      );
    }
    function hideLoad() {
      clearTimeout(loadTimer);
      loadEl.hidden = true;
    }
    signal.addEventListener('abort', () => clearTimeout(loadTimer));

    // Hangar photographs of each airframe in its maker's paint, rendered once into a picture.
    const THUMB_W = 480;
    const THUMB_H = 220;
    const thumbs = {};
    let thumbRig = null;
    function planeThumb(id) {
      if (id in thumbs) return thumbs[id];
      thumbs[id] = null;
      if (!renderer) return null;
      try {
        if (!thumbRig) {
          const scene = new THREE.Scene();
          // The same light as the sky over a theatre, a little brighter for the studio.
          scene.add(new THREE.HemisphereLight(0xdfefff, 0x445533, 0.95));
          const sun = new THREE.DirectionalLight(0xffffff, 1.05);
          sun.position.set(-4, 7, 5);
          scene.add(sun);
          const cam = new THREE.PerspectiveCamera(22, THUMB_W / THUMB_H, 1, 500);
          const rt = new THREE.WebGLRenderTarget(THUMB_W, THUMB_H, { samples: renderer.capabilities.isWebGL2 ? 4 : 0 });
          const cv = document.createElement('canvas');
          cv.width = THUMB_W;
          cv.height = THUMB_H;
          thumbRig = { scene, cam, rt, cv, buf: new Uint8Array(THUMB_W * THUMB_H * 4) };
        }
        const { scene, cam, rt, cv, buf } = thumbRig;
        const af = AIRFRAMES[id];
        const mesh = fighterMesh(af.color, af.accent, id);
        scene.add(mesh);
        const box = new THREE.Box3().setFromObject(mesh);
        const mid = box.getCenter(V());
        const size = box.getSize(V()).length();
        // Three-quarter view from above and ahead of the left wing, nose to the right.
        const dir = V(-0.78, 0.5, 0.38).normalize();
        cam.position.copy(mid).addScaledVector(dir, size * 1.2);
        cam.up.set(0, 1, 0);
        cam.lookAt(mid);
        cam.updateProjectionMatrix();
        const prevTarget = renderer.getRenderTarget();
        const prevColor = renderer.getClearColor(new THREE.Color());
        const prevAlpha = renderer.getClearAlpha();
        renderer.setRenderTarget(rt);
        renderer.setClearColor(0x000000, 0);
        renderer.clear();
        renderer.render(scene, cam);
        renderer.readRenderTargetPixels(rt, 0, 0, THUMB_W, THUMB_H, buf);
        renderer.setRenderTarget(prevTarget);
        renderer.setClearColor(prevColor, prevAlpha);
        scene.remove(mesh);
        const g = cv.getContext('2d');
        const img = g.createImageData(THUMB_W, THUMB_H);
        const row = THUMB_W * 4;
        for (let y = 0; y < THUMB_H; y++) img.data.set(buf.subarray((THUMB_H - 1 - y) * row, (THUMB_H - y) * row), y * row);
        g.putImageData(img, 0, 0);
        thumbs[id] = cv.toDataURL('image/png');
      } catch (error) {
        console.warn('[contrail] no hangar picture for', id, error);
      }
      return thumbs[id];
    }

    // ================================================================ renderer
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: prefs.quality !== 'low', powerPreference: 'high-performance' });
    } catch (error) {
      console.warn('[contrail] WebGL unavailable', error);
      overlay.show({
        title: '3D graphics are turned off',
        text: 'Contrail needs WebGL, which this browser or PC has disabled. The other games still work.',
        buttons: [{ label: 'Back to menu', primary: true, onClick: exit }],
      });
      return null;
    }
    const disposables = [];
    const keep = (x) => (disposables.push(x), x);
    const scene = new THREE.Scene();
    // A 3 m near plane (not 1 m) triples depth precision, which the shoreline needs.
    const camera = new THREE.PerspectiveCamera(70, 1, 3, 26000);
    const hemi = new THREE.HemisphereLight(0xdfefff, 0x445533, 0.9);
    const sun = new THREE.DirectionalLight(0xffffff, 0.9);
    scene.add(hemi, sun);
    scene.fog = new THREE.Fog(0xbfd8ee, 2500, 11000);

    function applyQuality() {
      renderer.setPixelRatio(prefs.quality === 'low' ? 0.6 : Math.min(window.devicePixelRatio || 1, 1.5));
      resize();
    }
    function resize() {
      const w = app.clientWidth || 1;
      const hh = app.clientHeight || 1;
      renderer.setSize(w, hh, false);
      camera.aspect = w / hh;
      camera.updateProjectionMatrix();
      sizeRetro();
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      hudCanvas.width = Math.round(w * ratio);
      hudCanvas.height = Math.round(hh * ratio);
      hg.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    const observer = new ResizeObserver(() => resize());
    observer.observe(app);

    // ---------------------------------------------------------------- screen filter
    // The look of a late-90s console on a CRT. The 3D view is drawn into a small buffer (360
    // lines by default, 160-720 on the title screen's slider). A pass at that size cuts colour
    // to 15 bits (32 levels a channel) with an ordered 4×4 dither, then blends each pixel with
    // its neighbours across the line, as a composite signal did, so the dither softens instead
    // of showing as a grid. Bright areas are blurred into a half-size glow buffer. The last
    // pass scales the result to the screen with sharp edges between pixels at any ratio, adds
    // faint scanlines, the glow (a phosphor bloom) and slightly darker corners.
    // Off, the view is drawn straight to the screen at full resolution.
    const LINES_MIN = 160;
    const LINES_MAX = 720;
    const LINES_DEFAULT = 360;
    const bufSize = new THREE.Vector2();
    const lowRes = new THREE.Vector2(1, 1);
    const retroTarget = (depth) =>
      keep(new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: depth, stencilBuffer: false }));
    const sceneTarget = retroTarget(true);
    const glowTarget = retroTarget(false);
    const ditherTarget = retroTarget(false);
    const retroCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quadGeo = keep(new THREE.PlaneGeometry(2, 2));
    function screenPass(uniforms, fragmentShader) {
      const passScene = new THREE.Scene();
      const mat = keep(
        new THREE.ShaderMaterial({
          uniforms,
          depthTest: false,
          depthWrite: false,
          vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
          fragmentShader,
        }),
      );
      passScene.add(new THREE.Mesh(quadGeo, mat));
      return passScene;
    }
    const lowSize = { value: lowRes };
    const glowPass = screenPass(
      { tex: { value: sceneTarget.texture }, texSize: lowSize },
      `uniform sampler2D tex; uniform vec2 texSize; varying vec2 vUv;
      vec3 bright(vec2 uv){ vec3 c = texture2D(tex, uv).rgb; return c * smoothstep(0.76, 1.0, dot(c, vec3(0.3, 0.59, 0.11))); }
      void main(){
        vec2 t = 1.0 / texSize;
        vec3 g = bright(vUv) * 0.2;
        for (int i = 0; i < 8; i++) {
          float a = float(i) * 0.7854;
          vec2 o = vec2(cos(a), sin(a)) * t;
          g += bright(vUv + o * 2.0) * 0.07 + bright(vUv + o * 4.5) * 0.03;
        }
        gl_FragColor = vec4(g, 1.0);
      }`,
    );
    const ditherPass = screenPass(
      { tex: { value: sceneTarget.texture }, texSize: lowSize },
      `uniform sampler2D tex; uniform vec2 texSize;
      // Full-colour pass-through: 15-bit Bayer dither is now localised to the skybox,
      // while STIPPLE_CUT keeps transparencies and fog stippled.
      void main(){
        gl_FragColor = texture2D(tex, (floor(gl_FragCoord.xy) + 0.5) / texSize);
      }`,
    );
    const outUniforms = {
      tex: { value: ditherTarget.texture },
      glow: { value: glowTarget.texture },
      texSize: lowSize,
      screen: { value: new THREE.Vector2(1, 1) },
      scan: { value: 0 },
      glowAmt: { value: 0.55 },
    };
    const outPass = screenPass(
      outUniforms,
      `uniform sampler2D tex; uniform sampler2D glow; uniform vec2 texSize; uniform vec2 screen; uniform float scan; uniform float glowAmt;
      void main(){
        vec2 uv = gl_FragCoord.xy / screen;
        vec2 texel = uv * texSize;
        vec2 scale = screen / texSize;
        // Sharp bilinear: flat inside each pixel, a one-screen-pixel blend at its edges.
        vec2 s = fract(texel) - 0.5;
        vec2 range = 0.5 - 0.5 / scale;
        vec2 f = (s - clamp(s, -range, range)) * scale + 0.5;
        vec3 c = texture2D(tex, (floor(texel) + f) / texSize).rgb;
        float gap = abs(fract(texel.y) - 0.5) * 2.0;
        c *= (1.0 - scan * gap * gap) * (1.0 + scan / 3.0);
        c += texture2D(glow, uv).rgb * glowAmt;
        vec2 q = uv - 0.5;
        c *= 1.0 - 0.32 * dot(q, q);
        gl_FragColor = vec4(c, 1.0);
      }`,
    );
    const retroOn = () => prefs.filter !== 'off';
    const retroLines = () => clamp(Math.round(+prefs.lines || LINES_DEFAULT), LINES_MIN, LINES_MAX);
    function sizeRetro() {
      renderer.getDrawingBufferSize(bufSize);
      const th = Math.max(1, Math.min(bufSize.y, retroLines()));
      const tw = Math.max(1, Math.round((bufSize.x * th) / bufSize.y));
      lowRes.set(tw, th);
      sceneTarget.setSize(tw, th);
      ditherTarget.setSize(tw, th);
      glowTarget.setSize(Math.ceil(tw / 2), Math.ceil(th / 2));
      outUniforms.screen.value.copy(bufSize);
      // Scanlines only once a line is a couple of screen pixels tall; finer, they would shimmer.
      outUniforms.scan.value = 0.28 * clamp((bufSize.y / th - 1.4) / 1.2, 0, 1);
    }
    /** Height in pixels of what the 3D scene is drawn into (particle sizes depend on it). */
    const viewLines = () => (retroOn() ? lowRes.y : bufSize.y);
    function drawScene() {
      const filtered = retroOn();
      renderer.setRenderTarget(filtered ? sceneTarget : null);
      renderer.render(scene, camera);
      if (flare.on) {
        renderer.autoClear = false;
        renderer.render(flareScene, flareCam);
        renderer.autoClear = true;
      }
      if (!filtered) return;
      renderer.setRenderTarget(glowTarget);
      renderer.render(glowPass, retroCam);
      renderer.setRenderTarget(ditherTarget);
      renderer.render(ditherPass, retroCam);
      renderer.setRenderTarget(null);
      renderer.render(outPass, retroCam);
    }

    // ---------------------------------------------------------------- sky
    const skyUniforms = {
      top: { value: new THREE.Color(0x1d56b0) },
      horizon: { value: new THREE.Color(0xaed3f0) },
      sunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
      sunColor: { value: new THREE.Color(0xfff1d6) },
      weatherFade: { value: 0.0 },
      weatherDim: { value: 1.0 },
      horizonBand: { value: 0.0 },
      bandColor: { value: new THREE.Color(0xffb463) },
      underTint: { value: 0.0 },
      fogCol: { value: scene.fog.color },
    };
    const sky = new THREE.Mesh(
      keep(new THREE.SphereGeometry(22000, 16, 12)),
      keep(
        new THREE.ShaderMaterial({
          uniforms: skyUniforms,
          side: THREE.BackSide,
          depthWrite: false,
          fog: false,
          vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunColor;
            uniform float weatherFade; uniform float weatherDim;
            uniform float horizonBand; uniform vec3 bandColor; uniform float underTint; uniform vec3 fogCol;
            varying vec3 vDir;
            void main() {
              vec3 d = normalize(vDir);
              float h = clamp(d.y, 0.0, 1.0);
              vec3 sky = mix(horizon, top, pow(h, 0.62));
              // Cool cobalt/slate darkening applies only while under an overcast ceiling.
              float lum = dot(sky, vec3(0.299, 0.587, 0.114));
              float wash = weatherFade + underTint * 0.24;
              sky = mix(sky, vec3(lum * 0.92, lum * 0.98, lum * 1.12), clamp(wash, 0.0, 0.72)) * (weatherDim * (1.0 - underTint * 0.14));
              vec3 sDir = normalize(sunDir);
              float sd = max(dot(d, sDir), 0.0);
              // Narrow golden horizon slot for two-layer underdeck sunset weather (kept below bloom blowout).
              if (horizonBand > 0.001) {
                float slot = exp(-pow((d.y - 0.025) * 18.0, 2.0));
                float towardSun = 0.22 + 0.78 * pow(sd, 1.8);
                sky = mix(sky, mix(bandColor * 0.92, vec3(0.98, 0.84, 0.58), pow(sd, 6.0)), clamp(slot * towardSun * horizonBand * 0.92, 0.0, 0.92));
                sky += bandColor * pow(sd, 12.0) * 0.22 * horizonBand * smoothstep(-0.04, 0.16, 0.16 - d.y);
              }
              float sunMask = 1.0 - clamp(weatherFade * 0.5, 0.0, 0.75);
              float sunPeak = horizonBand > 0.001 ? 0.55 : 1.2;
              sky += sunColor * (pow(sd, 18.0) * 0.14 + pow(sd, 340.0) * sunPeak) * sunMask;
              // Fade the bottom edge of the skybox directly into the scene fog colour so the
              // distant sea and terrain merge seamlessly with zero horizon seam.
              float hBlend = smoothstep(-0.02, 0.055, d.y);
              sky = mix(fogCol, sky, hBlend);
              // Localised 4x4 ordered Bayer 15-bit dither on the skybox gradients only.
              vec2 bCell = mod(floor(gl_FragCoord.xy), 4.0);
              vec2 bHalf = floor(bCell * 0.5);
              float bD = fract(bHalf.x * 0.5 + bHalf.y * bHalf.y * 0.75) * 0.25 + fract(bCell.x * 0.5 + bCell.y * bCell.y * 0.75);
              sky = floor(sky * 31.0 + bD) / 31.0;
              gl_FragColor = vec4(sky, 1.0);
            }`,
        }),
      ),
    );
    sky.renderOrder = -1;
    scene.add(sky);


    // ---------------------------------------------------------------- lens flare
    // A string of flat hexagons and rings from the sun through the middle of the view, drawn over
    // the 3D scene and under the screen filter. It fades out near the screen edge and while
    // terrain hides the sun; storms and overcast theatres turn it down or off.
    const flareScene = new THREE.Scene();
    const flareCam = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1);
    const hexGeo = keep(new THREE.CircleGeometry(1, 6));
    const flareRingGeo = keep(new THREE.RingGeometry(0.86, 1, 24));
    // [place along sun → centre, size as a share of half the view height, colour, opacity, shape]
    const flareParts = [
      [0, 0.15, 0xfff4d8, 0.2, 'ring'],
      [0, 0.05, 0xffffff, 0.35, 'hex'],
      [0.3, 0.03, 0xffd27a, 0.2, 'hex'],
      [0.55, 0.05, 0x7cf0d8, 0.12, 'hex'],
      [0.8, 0.02, 0xffffff, 0.2, 'hex'],
      [1.2, 0.08, 0x6aa8ff, 0.1, 'hex'],
      [1.5, 0.15, 0xffb36a, 0.09, 'ring'],
      [1.85, 0.045, 0xd58cff, 0.12, 'hex'],
    ].map(([t, size, color, opacity, shape]) => {
      const m = new THREE.Mesh(shape === 'hex' ? hexGeo : flareRingGeo, keep(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false })));
      m.scale.setScalar(size);
      flareScene.add(m);
      return { m, t, opacity };
    });
    const flare = { gain: 1, seen: 0, on: false };
    const flareSun = V();
    const flareFwd = V();
    function sunHidden(dir) {
      const p = camera.position;
      for (let d = 40; d < 7000; d *= 1.35) if (heightAt(p.x + dir.x * d, p.z + dir.z * d) > p.y + dir.y * d) return true;
      return false;
    }
    function updateFlare(dt) {
      const dir = skyUniforms.sunDir.value;
      camera.getWorldDirection(flareFwd);
      flareSun.copy(camera.position).addScaledVector(dir, 1000).project(camera);
      let want = 0;
      if (flare.gain > 0 && flareFwd.dot(dir) > 0 && flareSun.z < 1) {
        want = flare.gain * clamp((1.15 - Math.max(Math.abs(flareSun.x), Math.abs(flareSun.y))) / 0.3, 0, 1);
        if (want > 0 && sunHidden(dir)) want = 0;
      }
      flare.seen += (want - flare.seen) * Math.min(1, dt * 8);
      flare.on = flare.seen > 0.01;
      if (!flare.on) return;
      const a = camera.aspect;
      if (flareCam.right !== a) {
        flareCam.left = -a;
        flareCam.right = a;
        flareCam.updateProjectionMatrix();
      }
      for (const f of flareParts) {
        f.m.position.set(flareSun.x * a * (1 - f.t), flareSun.y * (1 - f.t), 0);
        f.m.material.opacity = f.opacity * flare.seen;
      }
    }

    // ---------------------------------------------------------------- sea
    function canvasTexture(draw, size = 256) {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      draw(c.getContext('2d'), size);
      const tex = keep(new THREE.CanvasTexture(c));
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      return tex;
    }
    // Waves: short light and dark dashes on a small tile, blown up in square texels.
    const waveTex = canvasTexture((g, s) => {
      g.fillStyle = '#808080';
      g.fillRect(0, 0, s, s);
      const r = rng(7);
      for (let i = 0; i < 70; i++) {
        const x = Math.floor(r() * s);
        const y = Math.floor(r() * s);
        const w = 3 + Math.floor(r() * 8);
        g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(20,40,60,0.2)';
        g.fillRect(x, y, w, 1);
        if (x + w > s) g.fillRect(x - s, y, w, 1); // wrap, so the tile has no seam
      }
    }, 64);
    waveTex.magFilter = THREE.NearestFilter;
    // One wave tile is 250 m, so moving the sea in 2000 m steps under the camera never
    // shifts the pattern (a tile that didn't divide the step made the waves jump).
    const SEA_SIZE = 60000;
    const SEA_STEP = 2000;
    waveTex.repeat.set(SEA_SIZE / 250, SEA_SIZE / 250);
    // Shallows: a texture of water depth over the terrain grid. The sea turns a lighter
    // colour over shallow water and fades out entirely at the shoreline, so the sea plane and
    // the land never fight over the same pixels where they meet.
    const seaUniforms = {
      depthMap: { value: null },
      depthUv: { value: new THREE.Vector3(1, 1, 1) },
      shallow: { value: new THREE.Color(0x46b4b4) },
    };
    const SHALLOW_RANGE = [-10, 70]; // metres of depth the map holds (negative is dry land)
    function setDepthMap(data, n, half) {
      if (seaUniforms.depthMap.value) seaUniforms.depthMap.value.dispose();
      const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
      tex.magFilter = tex.minFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
      seaUniforms.depthMap.value = tex;
      seaUniforms.depthUv.value.set(half, (n - 1) / (2 * half), n);
    }
    setDepthMap(new Uint8Array([255, 0, 0, 255]), 1, 1); // all deep until the terrain exists
    const seaMat = keep(new THREE.MeshPhongMaterial({ color: 0x1f5f8b, map: waveTex, specular: 0x557799, shininess: 60, transparent: true }));
    seaMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, seaUniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec3 depthUv;\nvarying vec2 vDepthUv;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvec4 seaWorld = modelMatrix * vec4(transformed, 1.0);\nvDepthUv = ((seaWorld.xz + depthUv.x) * depthUv.y + 0.5) / depthUv.z;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D depthMap;\nuniform vec3 shallow;\nvarying vec2 vDepthUv;')
        .replace(
          '#include <map_fragment>',
          `float waterDepth = texture2D(depthMap, vDepthUv).r * ${SHALLOW_RANGE[1] - SHALLOW_RANGE[0]}.0 - ${-SHALLOW_RANGE[0]}.0;
          diffuseColor.rgb = mix(shallow, diffuseColor.rgb, smoothstep(1.0, 38.0, waterDepth));
          diffuseColor.a *= smoothstep(0.0, 4.0, waterDepth);
          #include <map_fragment>`,
        );
      withCloudShadow(sh);
    };
    const sea = new THREE.Mesh(keep(new THREE.PlaneGeometry(SEA_SIZE, SEA_SIZE)), seaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.renderOrder = -1; // the first of the see-through things, so smoke and clouds draw over it
    scene.add(sea);

    // ---------------------------------------------------------------- screen-door transparency
    // See-through things (clouds, mist, leaves, gun smoke) are drawn solid with holes punched in
    // a fixed 4×4 ordered pattern, the way late-90s consoles faked transparency: a pixel is kept
    // where its coverage beats the pattern's threshold there. They write depth like solid models,
    // so nothing has to be sorted. The pattern is per pixel of whatever the scene is drawn into,
    // so with the retro filter on it lands on the filter's chunky pixels.
    const STIPPLE = `float stippleAt(vec2 p){ vec2 a = mod(floor(p), 4.0); vec2 b = floor(a * 0.5);
        return fract(b.x * 0.5 + b.y * b.y * 0.75) * 0.25 + fract(a.x * 0.5 + a.y * a.y * 0.75) + 0.03125; }
      #define STIPPLE_CUT(a) if ((a) < stippleAt(gl_FragCoord.xy)) discard;`;
    /** Shared by every effect shader: a clock for slow motion, and the scene fog. */
    const fxU = { time: { value: 0 }, fogColor: { value: scene.fog.color }, fogNear: { value: 2500 }, fogFar: { value: 11000 } };

    // Cards: flat squares that face the camera but stay upright (they turn about the vertical,
    // then tip towards the camera, so a roll of the view doesn't spin them), drawn as one
    // instanced batch. Each card has a centre, a size (half width, half height), a shade and a
    // seed, and a colour with a coverage the fragment shader turns into stipple.
    // `cull` is a GLSL test on the finished card (dist, size) that drops the whole card before
    // any of it is drawn: only for cards the fragment shader would wholly discard. `round`
    // draws the card as an octagon round the unit circle, for shaders that discard outside it.
    function cardBatch(capacity, { uniforms = {}, vertex = '', fragment, cull = '', round = false, parallel = false }) {
      const geo = keep(new THREE.InstancedBufferGeometry());
      if (round) {
        const k = 1 / Math.cos(Math.PI / 8);
        const ring = [];
        for (let i = 0; i < 8; i++) ring.push(Math.cos(((i + 0.5) * Math.PI) / 4) * k, Math.sin(((i + 0.5) * Math.PI) / 4) * k, 0);
        geo.setAttribute('position', new THREE.Float32BufferAttribute(ring, 3));
        geo.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6, 0, 6, 7]);
      } else {
        geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
        geo.setIndex([0, 1, 2, 0, 2, 3]);
      }
      const centre = new Float32Array(capacity * 3);
      const info = new Float32Array(capacity * 4);
      const look = new Float32Array(capacity * 4);
      for (const [name, arr, n] of [['centre', centre, 3], ['info', info, 4], ['look', look, 4]]) geo.setAttribute(name, new THREE.InstancedBufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage));
      geo.instanceCount = 0;
      const mat = keep(
        new THREE.ShaderMaterial({
          uniforms: { ...fxU, ...uniforms },
          vertexShader: `attribute vec3 centre; attribute vec4 info; attribute vec4 look;
            uniform float time; uniform float fogNear; uniform float fogFar;
            varying vec2 vUv; varying vec4 vLook; varying float vShade; varying float vSeed; varying float vFog; varying float vDist; varying float vSize; varying float vCamY;
            ${Object.keys(uniforms)
              .map((k) => `uniform ${uniforms[k].type} ${k};`)
              .join(' ')}
            void main(){
              vec3 c = centre; vec2 size = info.xy;
              ${vertex}
              vec3 toCam = cameraPosition - c; float dist = length(toCam);
              vec3 camFwd = normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]));
              vec3 f = ${parallel ? 'camFwd' : 'toCam / max(dist, 0.001)'};
              ${cull ? `if (${cull}) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }` : ''}
              vec3 refUp = abs(f.y) > 0.98 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
              vec3 right = normalize(cross(refUp, f)); vec3 up = cross(f, right);
              vec4 mv = viewMatrix * vec4(c + right * position.x * size.x + up * position.y * size.y, 1.0);
              gl_Position = projectionMatrix * mv;
              vUv = position.xy; vLook = look; vShade = info.z; vSeed = info.w; vDist = dist; vSize = size.x; vCamY = abs(camFwd.y);
              vFog = smoothstep(fogNear, fogFar, -mv.z); }`,
          fragmentShader: `uniform vec3 fogColor; uniform float fogFar; uniform float time;
            ${Object.keys(uniforms)
              .map((k) => `uniform ${uniforms[k].type} ${k};`)
              .join(' ')}
            varying vec2 vUv; varying vec4 vLook; varying float vShade; varying float vSeed; varying float vFog; varying float vDist; varying float vSize; varying float vCamY;
            ${STIPPLE}
            void main(){ ${fragment} }`,
        }),
      );
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      scene.add(mesh);
      return {
        centre,
        info,
        look,
        mesh,
        capacity,
        get count() {
          return geo.instanceCount;
        },
        set count(n) {
          geo.instanceCount = n;
          mesh.visible = n > 0;
        },
        upload() {
          for (const k of ['centre', 'info', 'look']) geo.attributes[k].needsUpdate = true;
        },
      };
    }

    // ---------------------------------------------------------------- clouds
    // Each cloud is a cluster of small puffs, flat discs in three tones (a shaded underside, the
    // body and a sunlit cap), lower puffs darker. The puffs churn slowly about their places and
    // the whole sky drifts on the wind, so the clusters keep changing shape. Their edges are
    // stippled, and a puff dissolves as the camera flies into it.
    // Shared cloud lighting constants keep puffs and horizontal underdeck sheets seamlessly blended.
    const CLOUD_CAP = 3400;
    const cloudU = {
      wind: { value: new THREE.Vector2(5, 2), type: 'vec2' },
      sunDir: { value: skyUniforms.sunDir.value, type: 'vec3' },
      horizonBand: { value: 0.0, type: 'float' },
      bandColor: { value: new THREE.Color(0xffb463), type: 'vec3' },
    };
    const clouds = cardBatch(CLOUD_CAP, {
      uniforms: cloudU,
      parallel: true,
      vertex: `float sd = info.w * 6.2832;
        c += vec3(sin(time * 0.05 + sd), 0.4 * sin(time * 0.07 + sd * 2.0), cos(time * 0.04 + sd * 3.0)) * size.x * 0.14;
        size *= 1.0 + 0.07 * sin(time * 0.09 + sd * 5.0);
        c.xz += wind * time;`,
      // A puff whose near dissolve and far fade multiply below the fragment shader's 0.06 cut is
      // discarded everywhere, so drop it before it's drawn: the picture is the same.
      cull: `smoothstep(0.28, 1.05, dist / size.x) * (1.0 - smoothstep(fogFar * 1.15, fogFar * 1.55, dist)) < 0.06`,
      round: true,
      fragment: `float d = length(vUv); if (d > 1.0) discard;
        // Stay solid and opaque further out; only dissolve near the far horizon
        float a = (1.0 - smoothstep(0.56 * vLook.a, 1.0, d)) * smoothstep(0.28, 1.05, vDist / vSize) * (1.0 - smoothstep(fogFar * 1.15, fogFar * 1.55, vDist));
        if (a < 0.06) discard;
        STIPPLE_CUT(a)
        // Matched vertical gradient with cloudSheets so puffs melt cleanly into their base sheet.
        float h = clamp(vUv.y * 0.36 + 0.54 + (vShade - 0.5) * 0.28, 0.0, 1.0);
        vec3 bottomCol = vec3(0.58, 0.67, 0.78);
        vec3 midCol    = vec3(0.84, 0.90, 0.96);
        vec3 topCol    = vec3(1.00, 1.00, 1.00);
        vec3 col = h < 0.48
          ? mix(bottomCol, midCol, smoothstep(0.0, 0.48, h))
          : mix(midCol, topCol, smoothstep(0.48, 0.96, h));
        col *= vLook.rgb;
        if (horizonBand > 0.001) {
          float rim = (0.35 + 0.65 * d) * pow(max(vUv.y * 0.5 + 0.5, 0.0), 1.4) * horizonBand;
          col = mix(col, bandColor, clamp(rim * 0.32, 0.0, 0.38));
        }
        gl_FragColor = vec4(mix(col, fogColor, vFog * 0.72), 1.0);`,
    });

    /** Every puff as x, y, z, radius (where it sits before the wind moves it), for fly-through checks. */
    let cloudPuffs = new Float32Array(0);
    /** Every 2D horizontal shelf as [x, y, z, halfW, halfL, rotY, density], for shadows & fly-throughs. */
    let cloudDeckShelves = [];
    /** The weather mode the sky was last built for. */
    let cloudMode = '';
    // The puffs are drawn nearest first, so the hidden parts of farther ones fail the depth test
    // before they are shaded. They are opaque stipple, so the order doesn't change the picture;
    // it is redone when the camera has moved 250 m or the wind has carried the sky 250 m.
    let cloudMaster = null;
    const cloudSortAt = new THREE.Vector3(1e9, 0, 0);
    let cloudSortT = 0;
    let cloudKey = new Float32Array(0);
    let cloudIdx = new Uint16Array(0);
    function sortClouds() {
      const n = clouds.count;
      if (!cloudMaster || !n) return;
      const cam = camera.position;
      const w = cloudU.wind.value;
      const t = fxU.time.value;
      if (cloudSortAt.distanceToSquared(cam) < 250 * 250 && Math.abs(t - cloudSortT) * Math.hypot(w.x, w.y) < 250) return;
      cloudSortAt.copy(cam);
      cloudSortT = t;
      if (cloudKey.length < n) {
        cloudKey = new Float32Array(n);
        cloudIdx = new Uint16Array(n);
      }
      const { centre, info, look } = cloudMaster;
      const ox = cam.x - w.x * t;
      const oz = cam.z - w.y * t;
      for (let i = 0; i < n; i++) {
        const dx = centre[i * 3] - ox;
        const dy = centre[i * 3 + 1] - cam.y;
        const dz = centre[i * 3 + 2] - oz;
        cloudKey[i] = dx * dx + dy * dy + dz * dz;
        cloudIdx[i] = i;
      }
      const idx = cloudIdx.subarray(0, n).sort((a, b) => cloudKey[a] - cloudKey[b]);
      for (let k = 0; k < n; k++) {
        const i = idx[k];
        clouds.centre.set(centre.subarray(i * 3, i * 3 + 3), k * 3);
        clouds.info.set(info.subarray(i * 4, i * 4 + 4), k * 4);
        clouds.look.set(look.subarray(i * 4, i * 4 + 4), k * 4);
      }
      clouds.upload();
    }

    // Horizontal stratus strips & sweeping 2D cloud shelves: stay flat in world XZ so cloud tops
    // and overcast ceilings read as solid, cohesive sheets when viewed from above or below.
    const STRATUS_CAP = 1400;
    const cloudSheets = (() => {
      const geo = keep(new THREE.InstancedBufferGeometry());
      geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3));
      geo.setIndex([0, 2, 1, 0, 3, 2]);
      const centre = new Float32Array(STRATUS_CAP * 3);
      const info = new Float32Array(STRATUS_CAP * 4); // [halfW, halfL, rotY, shade]
      const look = new Float32Array(STRATUS_CAP * 4); // [r, g, b, density]
      for (const [name, arr, n] of [['centre', centre, 3], ['info', info, 4], ['look', look, 4]]) {
        geo.setAttribute(name, new THREE.InstancedBufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage));
      }
      geo.instanceCount = 0;
      // Uniforms referenced inside the fragment shader must also be declared there!
      const sheetMat = keep(
        new THREE.ShaderMaterial({
          uniforms: { ...fxU, wind: cloudU.wind, sunDir: skyUniforms.sunDir, horizonBand: skyUniforms.horizonBand, bandColor: skyUniforms.bandColor },
          side: THREE.DoubleSide,
          vertexShader: `attribute vec3 centre; attribute vec4 info; attribute vec4 look;
            uniform float time; uniform float fogNear; uniform float fogFar; uniform vec2 wind;
            varying vec2 vUv; varying vec4 vLook; varying float vShade; varying float vFog; varying float vDist; varying float vVert; varying vec3 vWorldPos;
            void main(){
              vec3 c = centre;
              c.xz += wind * time;
              float ca = cos(info.z), sa = sin(info.z);
              vec2 p = position.xz * info.xy;
              vec3 worldPos = c + vec3(p.x * ca - p.y * sa, 0.0, p.x * sa + p.y * ca);
              vec4 mv = viewMatrix * vec4(worldPos, 1.0);
              gl_Position = projectionMatrix * mv;
              vUv = position.xz; vLook = look; vShade = info.w; vDist = length(cameraPosition - worldPos);
              vVert = abs(cameraPosition.y - c.y); vWorldPos = worldPos;
              vFog = smoothstep(fogNear, fogFar, -mv.z);
            }`,
          fragmentShader: `uniform vec3 fogColor; uniform float fogFar; uniform float time;
            uniform vec3 sunDir; uniform float horizonBand; uniform vec3 bandColor;
            varying vec2 vUv; varying vec4 vLook; varying float vShade; varying float vFog; varying float vDist; varying float vVert; varying vec3 vWorldPos;
            ${STIPPLE}
            void main(){
              float r = length(vUv);
              if (r > 1.0) discard;
              float a = atan(vUv.y, vUv.x);
              bool isStratus = vShade > 0.85;
              vec3 viewDir = normalize(vWorldPos - cameraPosition);

              float d;
              if (isStratus) {
                vec2 p = vUv * vec2(2.0, 1.15);
                float n1 = sin(p.x * 3.1 + p.y * 1.7) * cos(p.y * 2.9 - p.x * 1.3);
                float n2 = sin(p.x * 7.3 - p.y * 5.1) * 0.45 + cos(p.x * 13.0 + p.y * 9.0) * 0.22;
                float lobes = 0.07 * sin(a * 3.0 + 0.8) + 0.05 * cos(a * 5.0 - 1.4);
                float edgePin = 1.0 - smoothstep(0.55, 0.96, r);
                d = r + (lobes + n1 * 0.20 + n2 * 0.13) * edgePin;
              } else {
                vec2 p = vUv * 2.6;
                float puffs = 0.13 * sin(a * 5.0 + 0.4) + 0.11 * cos(a * 7.0 - 1.1) + 0.08 * sin(a * 11.0 + 2.1);
                float billows = sin(p.x * 3.2 + p.y * 2.7) * cos(p.y * 3.4 - p.x * 2.5) * 0.18;
                float edgePin = 1.0 - smoothstep(0.55, 0.96, r);
                d = r + (puffs + billows) * edgePin;
              }
              if (d > 0.96) discard;

              float sliceFade = smoothstep(22.0, 120.0, vVert);
              float angleFade = isStratus ? smoothstep(0.035, 0.24, abs(viewDir.y)) : 1.0;
              float edge = 1.0 - smoothstep(isStratus ? 0.28 : 0.62, 0.94, d);
              float alpha = edge * vLook.a * sliceFade * angleFade * (1.0 - smoothstep(fogFar * 1.15, fogFar * 1.55, vDist));
              if (alpha < 0.05) discard;
              STIPPLE_CUT(alpha)

              // Identical palette to clouds cardBatch so sheets merge invisibly under/inside puffs.
              vec3 bottomCol = vec3(0.58, 0.67, 0.78);
              vec3 midCol    = vec3(0.84, 0.90, 0.96);
              vec3 topCol    = vec3(1.00, 1.00, 1.00);
              vec3 col;
              if (isStratus) {
                col = mix(vec3(0.92, 0.96, 1.00), topCol, gl_FrontFacing ? 1.0 : 0.65);
              } else {
                float coreMask = 1.0 - smoothstep(0.18, 0.92, d);
                vec3 underCol  = mix(midCol, bottomCol, coreMask);
                vec3 overCol   = mix(midCol, topCol, 0.35 + vShade * 0.45);
                col = gl_FrontFacing ? overCol : underCol;
              }
              col *= vLook.rgb;
              if (horizonBand > 0.001) {
                float sd = max(dot(viewDir, normalize(sunDir)), 0.0);
                float rim = (1.0 - edge * 0.55) * pow(sd, 3.0) * horizonBand;
                col = mix(col, bandColor, clamp(rim * 0.52, 0.0, 0.48));
              }
              gl_FragColor = vec4(mix(col, fogColor, vFog * 0.72), 1.0);
            }`,
        }),
      );
      const mesh = new THREE.Mesh(geo, sheetMat);
      mesh.frustumCulled = false;
      scene.add(mesh);
      return {
        centre, info, look, mesh,
        get count() { return geo.instanceCount; },
        set count(n) { geo.instanceCount = n; mesh.visible = n > 0; },
        upload() { for (const k of ['centre', 'info', 'look']) geo.attributes[k].needsUpdate = true; },
      };
    })();

    // Cloud shadows: both the 2D shelves and individual puffs cast onto a 256x256 map that drifts with the wind.
    const SHADOW_SPAN = 34000;
    const cloudShadowU = {
      cloudShadow: { value: null },
      cloudOff: { value: new THREE.Vector2() },
    };
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = shadowCanvas.height = 256;
    cloudShadowU.cloudShadow.value = keep(new THREE.CanvasTexture(shadowCanvas));
    function paintCloudShadows(sunDir) {
      const g = shadowCanvas.getContext('2d');
      const s = shadowCanvas.width / SHADOW_SPAN;
      const half = SHADOW_SPAN / 2;
      const k = sunDir.y > 0.2 ? 1 / sunDir.y : 5;

      // 1. Paint exact 1:1 ground shadows from the 2D cloud shelves
      if (cloudDeckShelves.length) {
        // A fresh opaque-black image so the canvas is never read back (Chrome warns about readbacks).
        const img = g.createImageData(256, 256);
        const data = img.data;
        for (let i = 3; i < data.length; i += 4) data[i] = 255;
        for (let i = 0; i < cloudDeckShelves.length; i++) {
          const [x, y, z, halfW, halfL, rotY, density, isStratus] = cloudDeckShelves[i];
          const cx = x - sunDir.x * y * k;
          const cz = z - sunDir.z * y * k;
          const ca = Math.cos(rotY);
          const sa = Math.sin(rotY);
          const reach = Math.hypot(halfW, halfL) * 1.25;
          const px0 = Math.max(0, Math.floor((cx - reach + half) * s));
          const px1 = Math.min(255, Math.ceil((cx + reach + half) * s));
          const pz0 = Math.max(0, Math.floor((cz - reach + half) * s));
          const pz1 = Math.min(255, Math.ceil((cz + reach + half) * s));

          for (let pz = pz0; pz <= pz1; pz++) {
            const wz = (pz + 0.5) / s - half - cz;
            for (let px = px0; px <= px1; px++) {
              const wx = (px + 0.5) / s - half - cx;
              // Inverse-rotate world delta into the shelf's local UV space [-1, 1]
              const u = (wx * ca + wz * sa) / halfW;
              const v = (-wx * sa + wz * ca) / halfL;
              const r = Math.hypot(u, v);
              if (r > 1.25) continue;

              let d;
              if (isStratus) {
                const a = Math.atan2(v, u);
                const bx = u * 2.2;
                const by = v * 1.0;
                const n1 = Math.sin(bx * 3.1 + by * 1.7) * Math.cos(by * 2.9 - bx * 1.3);
                const n2 = Math.sin(bx * 7.3 - by * 5.1) * 0.45 + Math.cos(bx * 13.0 + by * 9.0) * 0.22;
                const lobes = 0.14 * Math.sin(a * 3.0 + 0.8) + 0.10 * Math.cos(a * 5.0 - 1.4);
                const edgePin = r < 0.68 ? 1 : r > 0.98 ? 0 : 1 - smooth01((r - 0.68) / 0.30);
                d = r + (lobes + n1 * 0.24 + n2 * 0.15) * edgePin;
              } else {
                const a = Math.atan2(v, u);
                const bx = u * 2.6;
                const by = v * 2.6;
                const puffs = 0.13 * Math.sin(a * 5.0 + 0.4) + 0.11 * Math.cos(a * 7.0 - 1.1) + 0.08 * Math.sin(a * 11.0 + 2.1);
                const billows = Math.sin(bx * 3.2 + by * 2.7) * Math.cos(by * 3.4 - bx * 2.5) * 0.18;
                const edgePin = r < 0.55 ? 1 : r > 0.96 ? 0 : 1 - smooth01((r - 0.55) / 0.41);
                d = r + (puffs + billows) * edgePin;
              }
              if (d >= 0.96) continue;

              const edge = d <= 0.68 ? 1.0 : 1.0 - (d - 0.68) / 0.28;
              const val = Math.round(edge * density * 195);
              const idx = (pz * 256 + px) * 4;
              if (val > data[idx]) data[idx] = data[idx + 1] = data[idx + 2] = val;
            }
          }
        }
        g.putImageData(img, 0, 0);
      } else {
        g.fillStyle = '#000';
        g.fillRect(0, 0, 256, 256);
      }

      // 2. Paint radial shadows from volumetric puffs
      for (let i = 0; i < cloudPuffs.length; i += 4) {
        const x = (cloudPuffs[i] - sunDir.x * cloudPuffs[i + 1] * k + half) * s;
        const z = (cloudPuffs[i + 2] - sunDir.z * cloudPuffs[i + 1] * k + half) * s;
        const rad = cloudPuffs[i + 3] * 0.95 * s;
        const grad = g.createRadialGradient(x, z, 0, x, z, rad);
        grad.addColorStop(0, 'rgba(255,255,255,0.75)');
        grad.addColorStop(0.6, 'rgba(255,255,255,0.5)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grad;
        g.fillRect(x - rad, z - rad, rad * 2, rad * 2);
      }
      cloudShadowU.cloudShadow.value.needsUpdate = true;
    }

    /** Shader edits that darken a lit surface under the cloud shadows (terrain and sea). */
    function withCloudShadow(sh) {
      Object.assign(sh.uniforms, cloudShadowU);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec2 cloudOff;\nvarying vec2 vCloudUv;')
        .replace('#include <project_vertex>', `#include <project_vertex>\nvCloudUv = ((modelMatrix * vec4(transformed, 1.0)).xz - cloudOff) / ${SHADOW_SPAN}.0 + 0.5;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform sampler2D cloudShadow;\nvarying vec2 vCloudUv;\n${STIPPLE}`)
        .replace('#include <map_fragment>', '#include <map_fragment>\nif (texture2D(cloudShadow, vCloudUv).r > stippleAt(gl_FragCoord.xy)) diffuseColor.rgb *= 0.74;');
    }

    function buildClouds(seed, weather) {
      const r = rng(seed);
      const low = prefs.quality === 'low';
      const col = new THREE.Color(weather.tint);
      const puffs = [];
      const shelves = [];
      let n = 0;
      let sn = 0;

      // Randomize compass wind direction for this sortie while keeping the weather's wind speed
      // The sky drifts by wind * the effect clock, so restart the clock with each sortie:
      // otherwise the clouds start already blown downwind by however long the game has been open.
      fxU.time.value = 0;
      const windSpeed = weather.speed || 30;
      const windAng = r() * Math.PI * 2;
      cloudU.wind.value.set(Math.cos(windAng) * windSpeed, Math.sin(windAng) * windSpeed);

      function pushPuff(x, y, z, radX, radY, lift, density, shadeBoost = 1.0) {
        if (n >= CLOUD_CAP) return;
        clouds.centre.set([x, y, z], n * 3);
        clouds.info.set([radX, radY, lift, r()], n * 4);
        clouds.look.set([col.r * shadeBoost, col.g * shadeBoost, col.b * shadeBoost, density], n * 4);
        puffs.push(x, y, z, radX);
        n++;
      }

      function pushSheet(x, y, z, halfW, halfL, rotY, shade, density) {
        if (sn >= STRATUS_CAP) return;
        cloudSheets.centre.set([x, y, z], sn * 3);
        cloudSheets.info.set([halfW, halfL, rotY, shade], sn * 4);
        cloudSheets.look.set([col.r, col.g, col.b, density], sn * 4);
        shelves.push([x, y, z, halfW, halfL, rotY, density, shade > 0.85 ? 1 : 0]);
        sn++;
      }

      // Helper: generates volumetric puff clusters first, then fits the 2D underdeck strictly inside their footprint
      function spawnShelfCluster(sx, sy, sz, halfW, halfL, rot, anchors, sizeMin, sizeMax, flatRatio, density, budget = Infinity) {
        const ca = Math.cos(rot), sa = Math.sin(rot);
        const shelfScale = Math.min(halfW, halfL) * 0.85;
        let maxAbsX = 0;
        let maxAbsZ = 0;
        let sumX = 0;
        let sumZ = 0;
        let spawned = 0;

        for (let a = 0; a < anchors && n < CLOUD_CAP; a++) {
          const isCenter = a === 0 && anchors > 2;
          const ringCount = Math.max(1, anchors - (anchors > 2 ? 1 : 0));
          const ringAng = (a / ringCount) * Math.PI * 2 + (r() - 0.5) * 0.75;
          const ringRad = isCenter ? (r() * 0.22) : (0.42 + r() * 0.26);
          const lx = Math.cos(ringAng) * ringRad * halfW;
          const lz = Math.sin(ringAng) * ringRad * halfL;
          const cx = sx + lx * ca - lz * sa;
          const cz = sz + lx * sa + lz * ca;

          const size = Math.max(sizeMin, Math.min(sizeMax, shelfScale * (0.90 + r() * 0.35)));
          const ang = windAng + (r() - 0.5) * 0.45;
          const pca = Math.cos(ang), psa = Math.sin(ang);
          const many = Math.min(Math.round((low ? 10 : 18) + size / (low ? 220 : 110)), Math.max(4, Math.floor(budget / anchors)));

          for (let k = 0; k < many && n < CLOUD_CAP; k++) {
            const rr = Math.pow(r(), 0.62);
            const t = r() * Math.PI * 2;
            const px = Math.cos(t) * rr * size * 0.60;
            const pz = Math.sin(t) * rr * size * 0.34;
            const dome = Math.sqrt(Math.max(0, 1 - rr * rr));
            const lift = dome * (0.25 + r() * 0.75);
            const radX = size * (low ? 0.40 : 0.33) * (0.65 + 0.35 * dome) * (0.85 + r() * 0.35);
            const radY = radX * (flatRatio + r() * 0.16);
            const wx = cx + px * pca - pz * psa;
            const wz = cz + px * psa + pz * pca;
            pushPuff(wx, sy + lift * size * 0.26 + radY * 0.38, wz, radX, radY, lift, 0.95 + r() * 0.05);

            // Track actual puff reach in the shelf's local rotated frame
            const dx = wx - sx;
            const dz = wz - sz;
            const locX = Math.abs(dx * ca + dz * sa) + radX * 0.35;
            const locZ = Math.abs(-dx * sa + dz * ca) + radX * 0.35;
            if (locX > maxAbsX) maxAbsX = locX;
            if (locZ > maxAbsZ) maxAbsZ = locZ;
            sumX += wx;
            sumZ += wz;
            spawned++;
          }
        }

        // Fit the 2D underdeck to 82% of the actual puff bounding box so puffs always overhang the flat edge
        if (spawned > 0) {
          const fitX = sumX / spawned;
          const fitZ = sumZ / spawned;
          pushSheet(fitX, sy, fitZ, maxAbsX * 0.82, maxAbsZ * 0.82, rot, 0.74, density);
        }
      }

      // Helper to push a sheet with custom RGB tint (used by two-layer underdeck weather).
      function pushSheetCol(x, y, z, halfW, halfL, rotY, shade, density, rr, gg, bb) {
        if (sn >= STRATUS_CAP) return;
        cloudSheets.centre.set([x, y, z], sn * 3);
        cloudSheets.info.set([halfW, halfL, rotY, shade], sn * 4);
        cloudSheets.look.set([rr, gg, bb, density], sn * 4);
        shelves.push([x, y, z, halfW, halfL, rotY, density, shade > 0.85 ? 1 : 0]);
        sn++;
      }

      function pushPuffCol(x, y, z, radX, radY, lift, density, rr, gg, bb) {
        if (n >= CLOUD_CAP) return;
        clouds.centre.set([x, y, z], n * 3);
        clouds.info.set([radX, radY, lift, r()], n * 4);
        clouds.look.set([rr, gg, bb, density], n * 4);
        puffs.push(x, y, z, radX);
        n++;
      }

      // 1. High-altitude stratus strips (softened width/edges along wind)
      if (weather.mode !== 'haze' && weather.mode !== 'fogbank' && weather.mode !== 'underdeck') {
        const stripCount = weather.mode === 'cirrus' ? 20 : weather.mode === 'overcast' ? 28 : 22;
        const sheetWindRot = Math.PI * 0.5 - windAng;
        for (let i = 0; i < stripCount && sn < STRATUS_CAP; i++) {
          const sx = (r() * 2 - 1) * 15500;
          const sz = (r() * 2 - 1) * 15500;
          const sy = 5600 + r() * 1400;
          const rot = sheetWindRot + (r() - 0.5) * 0.16;
          const halfLen = 2800 + r() * 2800;
          const halfWid = 520 + r() * 440;
          const dens = weather.mode === 'cirrus' ? 0.5 : 0.62;
          pushSheet(sx, sy, sz, halfWid, halfLen, rot, 0.9, dens);
        }
      }

      // 2. Main cloud formations (all volumetric cloud modes start from 2D shelves, kept clear of terrain peaks)
      let maxTerrainH = 0;
      if (heights) for (let i = 0; i < heights.length; i++) if (heights[i] > maxTerrainH) maxTerrainH = heights[i];
      const clearDeck = (base, pad = 280) => Math.max(base, maxTerrainH + pad);
      const sheetWindRot = Math.PI * 0.5 - windAng;
      if (weather.mode === 'underdeck') {
        // Two-layer cloud sandwich: BOTH layers get matching horizontal base sheets AND sculpted
        // volumetric puffs tinted identically so puffs and sheets blend into one solid mass.
        const cols = low ? 3 : 4;
        const cells = cols * cols;
        const step = 28500 / cols;
        const grow = step / 7200;
        const lowerBase = clearDeck(1220, 320);
        const upperBase = Math.max(3540, lowerBase + 1850);
        weatherLook.ceilingY = upperBase;
        // Lower cloud sea: pale blue-grey billowing tops, shaded troughs, safely above terrain peaks.
        for (let c = 0; c < cells && sn < STRATUS_CAP; c++) {
          const sx = ((c % cols) - (cols - 1) / 2) * step + (r() - 0.5) * 2000;
          const sz = (Math.floor(c / cols) - (cols - 1) / 2) * step + (r() - 0.5) * 2000;
          const sy = lowerBase + (r() - 0.5) * 160;
          const rot = sheetWindRot + (r() - 0.5) * 0.3;
          const halfW = (3800 + r() * 1300) * grow;
          const halfL = (4200 + r() * 1500) * grow;
          const lr = 0.78, lg = 0.85, lb = 0.96;
          pushSheetCol(sx, sy, sz, halfW, halfL, rot, 0.76, 0.96, lr, lg, lb);
          const anchors = low ? 3 : 5;
          for (let a = 0; a < anchors && n < CLOUD_CAP; a++) {
            const cx = sx + (r() - 0.5) * halfW * 1.15;
            const cz = sz + (r() - 0.5) * halfL * 1.15;
            const size = 1250 + r() * 1450;
            const many = low ? 5 : 9;
            for (let k = 0; k < many && n < CLOUD_CAP; k++) {
              const radX = size * (0.38 + r() * 0.22);
              const radY = radX * (0.32 + r() * 0.14);
              const s = 0.88 + r() * 0.18;
              pushPuffCol(cx + (r() - 0.5) * size, sy + 60 + r() * 190, cz + (r() - 0.5) * size, radX, radY, 0.5 + r() * 0.5, 0.95, lr * s, lg * s, lb * s);
            }
          }
        }
        // Upper brooding slate ceiling: matching sheets AND fluffy puffs underneath and above.
        for (let c = 0; c < cells && sn < STRATUS_CAP; c++) {
          if (r() < (weather.gapChance || 0.14)) continue;
          const sx = ((c % cols) - (cols - 1) / 2) * step + (r() - 0.5) * 2200;
          const sz = (Math.floor(c / cols) - (cols - 1) / 2) * step + (r() - 0.5) * 2200;
          const sy = upperBase + (r() - 0.5) * 200;
          const rot = sheetWindRot + (r() - 0.5) * 0.25;
          const halfW = (3900 + r() * 1300) * grow;
          const halfL = (4300 + r() * 1500) * grow;
          const rift = r() < 0.25;
          const ur = rift ? 0.74 : 0.48;
          const ug = rift ? 0.82 : 0.57;
          const ub = rift ? 0.94 : 0.74;
          pushSheetCol(sx, sy, sz, halfW, halfL, rot, 0.35, rift ? 0.7 : 0.96, ur, ug, ub);
          const anchors = low ? 3 : 5;
          for (let a = 0; a < anchors && n < CLOUD_CAP; a++) {
            const cx = sx + (r() - 0.5) * halfW * 1.1;
            const cz = sz + (r() - 0.5) * halfL * 1.1;
            const size = 1250 + r() * 1500;
            const many = low ? 5 : 9;
            for (let k = 0; k < many && n < CLOUD_CAP; k++) {
              const radX = size * (0.38 + r() * 0.22);
              const radY = radX * (0.36 + r() * 0.16);
              const above = k % 2 === 0;
              const py = above ? sy + radY * 0.42 + r() * 140 : sy - radY * 0.26 - r() * 90;
              const s = above ? 1.12 + r() * 0.18 : 0.88 + r() * 0.16;
              pushPuffCol(cx + (r() - 0.5) * size, py, cz + (r() - 0.5) * size, radX, radY, above ? 0.8 : 0.2, 0.94, ur * s, ug * s, ub * s);
            }
          }
        }
      } else if (weather.mode === 'overcast') {
        const cols = low ? 3 : 4;
        const cells = cols * cols;
        const step = 27200 / cols;
        const grow = step / 6800;
        const anchors = low ? 4 : 6;
        const deckBase = clearDeck(2450, 300);
        weatherLook.ceilingY = deckBase;
        for (let c = 0; c < cells && sn < STRATUS_CAP; c++) {
          if (r() < (weather.gapChance || 0)) continue;
          const sx = ((c % cols) - (cols - 1) / 2) * step + (r() - 0.5) * 2400;
          const sz = (Math.floor(c / cols) - (cols - 1) / 2) * step + (r() - 0.5) * 2400;
          const sy = deckBase + (r() - 0.5) * 220;
          const rot = sheetWindRot + (r() - 0.5) * 0.28;
          const halfW = (3800 + r() * 1400) * grow;
          const halfL = (4200 + r() * 1600) * grow;
          spawnShelfCluster(sx, sy, sz, halfW, halfL, rot, anchors, 1100, 2400, 0.68, 1.0, (CLOUD_CAP - n) / (cells - c));
        }
      } else if (weather.mode === 'strato') {
        const deckY = clearDeck(2200 + r() * 500, 300);
        const shelfCount = low ? 5 : 8;
        for (let s = 0; s < shelfCount && sn < STRATUS_CAP; s++) {
          const sx = (r() * 2 - 1) * 11500;
          const sz = (r() * 2 - 1) * 11500;
          const sy = deckY + (r() - 0.5) * 220;
          const rot = sheetWindRot + (r() - 0.5) * 0.28;
          const halfW = 2600 + r() * 1500;
          const halfL = 3200 + r() * 1800;
          const anchors = low ? 4 : 7;
          spawnShelfCluster(sx, sy, sz, halfW, halfL, rot, anchors, 1100, 2400, 0.68, 1.0, (CLOUD_CAP - n) / (shelfCount - s));
        }
      } else if (weather.mode === 'thunder') {
        // Towering thunderheads: flared lower cumulus base + tall central pillar + wide anvil top
        const baseFloor = clearDeck(1450, 280);
        weatherLook.ceilingY = baseFloor + 650;
        const shelfCount = low ? 5 : 8;
        for (let s = 0; s < shelfCount && sn < STRATUS_CAP; s++) {
          const sx = (r() * 2 - 1) * 12500;
          const sz = (r() * 2 - 1) * 12500;
          const base = baseFloor + r() * 550;
          const rot = sheetWindRot + (r() - 0.5) * 0.35;
          const ca = Math.cos(rot), sa = Math.sin(rot);
          const towers = low ? 2 : 3;

          let maxBaseX = 0;
          let maxBaseZ = 0;
          let sumBaseX = 0;
          let sumBaseZ = 0;
          let baseCount = 0;

          for (let a = 0; a < towers && n < CLOUD_CAP; a++) {
            const lx = (r() * 2 - 1) * 900;
            const lz = (r() * 2 - 1) * 1200;
            const cx = sx + lx * ca - lz * sa;
            const cz = sz + lx * sa + lz * ca;
            const size = 1400 + r() * 1700;

            // 1. Flared dark cumulus base skirt around the foot of the pillar
            const skirtMany = low ? 6 : 10;
            for (let b = 0; b < skirtMany && n < CLOUD_CAP; b++) {
              const ang = (b / skirtMany) * Math.PI * 2 + (r() - 0.5) * 0.5;
              const rad = size * (0.48 + r() * 0.34);
              const wx = cx + Math.cos(ang) * rad;
              const wz = cz + Math.sin(ang) * rad * 0.85;
              const radX = size * (0.34 + r() * 0.14);
              const radY = radX * 0.62;
              pushPuff(wx, base + radY * 0.45 + r() * 120, wz, radX, radY, 0.08 + r() * 0.12, 0.96, 0.72);

              const dx = wx - sx;
              const dz = wz - sz;
              const locX = Math.abs(dx * ca + dz * sa) + radX * 0.3;
              const locZ = Math.abs(-dx * sa + dz * ca) + radX * 0.3;
              if (locX > maxBaseX) maxBaseX = locX;
              if (locZ > maxBaseZ) maxBaseZ = locZ;
              sumBaseX += wx;
              sumBaseZ += wz;
              baseCount++;
            }

            // 2. Vertical convective pillar + spreading upper anvil
            const many = low ? 14 : 24;
            for (let k = 0; k < many && n < CLOUD_CAP; k++) {
              const hFrac = k / many;
              const spread = hFrac > 0.72 ? 0.88 : (0.50 - hFrac * 0.20);
              const rr = Math.pow(r(), 0.65);
              const t = r() * Math.PI * 2;
              const px = Math.cos(t) * rr * size * spread;
              const pz = Math.sin(t) * rr * size * spread * 0.7;
              const radX = size * (hFrac > 0.75 ? 0.40 : 0.30) * (0.85 + r() * 0.3);
              const radY = radX * (hFrac > 0.75 ? 0.48 : 0.82);
              const y = base + hFrac * size * 1.15 + radY * 0.45;
              const shade = 0.74 + hFrac * 0.34;
              pushPuff(cx + px * ca - pz * sa, y, cz + px * sa + pz * ca, radX, radY, hFrac, 0.96 + r() * 0.04, shade);
            }
          }

          // Size the base underdeck strictly to 78% of the lower base puffs so it never pokes out
          if (baseCount > 0) {
            pushSheet(sumBaseX / baseCount, base + 90, sumBaseZ / baseCount, maxBaseX * 0.78, maxBaseZ * 0.78, rot, 0.28, 1.0);
          }
        }
      } else if (weather.mode === 'cirrus') {
        // Clear weather: a scatter of thin, high wisps stretched along the wind.
        const wisps = low ? Math.round((weather.count || 26) * 0.6) : weather.count || 26;
        for (let i = 0; i < wisps && n < CLOUD_CAP && sn < STRATUS_CAP; i++) {
          const cx = (r() * 2 - 1) * 14000;
          const cz = (r() * 2 - 1) * 14000;
          const sheetRot = sheetWindRot + (r() - 0.5) * 0.3;
          const ca = Math.cos(sheetRot), sa = Math.sin(sheetRot);
          const size = 1400 + r() * 2200;
          const base = 4400 + r() * 1200;
          // Bright, stretched stratus under-ribbon aligned with the cirrus puffs
          pushSheet(cx, base - 45, cz, size * 0.24, size * 1.15, sheetRot, 0.92, 0.62);
          const many = low ? 8 : 14;
          for (let k = 0; k < many && n < CLOUD_CAP; k++) {
            const along = ((k / many) - 0.5) * size * 1.8 + (r() - 0.5) * 220;
            const across = (r() - 0.5) * size * 0.20;
            const radX = size * (0.36 + r() * 0.20);
            const radY = radX * (0.26 + r() * 0.10);
            pushPuff(cx + along * ca - across * sa, base + (r() - 0.5) * 110, cz + along * sa + across * ca, radX, radY, 0.80 + r() * 0.20, 0.78 + r() * 0.18);
          }
        }
      } else if (weather.mode === 'haze' || weather.mode === 'fogbank') {
        const isFog = weather.mode === 'fogbank';
        const bands = low ? 10 : 16;
        for (let i = 0; i < bands && sn < STRATUS_CAP; i++) {
          const cx = (r() * 2 - 1) * 14000;
          const cz = (r() * 2 - 1) * 14000;
          const base = isFog ? (550 + r() * 550) : (850 + r() * 950);
          const rot = sheetWindRot + (r() - 0.5) * 0.5;
          const halfW = 1300 + r() * 900;
          const halfL = 1600 + r() * 1100;
          pushSheet(cx, base, cz, halfW, halfL, rot, 0.70, isFog ? 0.56 : 0.44);
        }
      } else {
        const shelfCount = low ? 7 : 12;
        const cumBase = clearDeck(1650, 260);
        for (let s = 0; s < shelfCount && sn < STRATUS_CAP; s++) {
          const sx = (r() * 2 - 1) * 13500;
          const sz = (r() * 2 - 1) * 13500;
          const sy = cumBase + r() * 1450;
          const rot = sheetWindRot + (r() - 0.5) * 0.45;
          const halfW = 1250 + r() * 850;
          const halfL = 1550 + r() * 1050;
          const anchors = low ? 2 : (2 + Math.floor(r() * 3));
          spawnShelfCluster(sx, sy, sz, halfW, halfL, rot, anchors, 950, 2100, 0.74, 0.96);
        }
      }


      cloudPuffs = new Float32Array(puffs);
      cloudDeckShelves = shelves;
      cloudMode = weather.mode;
      const [vr, vg, vb] = weather.veil || [0.886, 0.91, 0.94];
      veilU.veilColor.value.setRGB(vr, vg, vb).multiply(col);
      clouds.count = n;
      cloudMaster = { centre: clouds.centre.slice(0, n * 3), info: clouds.info.slice(0, n * 4), look: clouds.look.slice(0, n * 4) };
      cloudSortAt.set(1e9, 0, 0);
      sortClouds();
      cloudSheets.count = sn;
      cloudSheets.upload();
      paintCloudShadows(skyUniforms.sunDir.value);
    }

      // Inside a cloud the view whites out in stipple, thickest towards the edges of the screen.
      const veilU = { veil: { value: 0 }, veilColor: { value: new THREE.Color(0xe2e8f0) } };
      const cloudVeil = new THREE.Mesh(
      quadGeo,
      keep(
      new THREE.ShaderMaterial({
      uniforms: veilU,
      transparent: true,
      depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float veil; uniform vec3 veilColor; varying vec2 vUv; ${STIPPLE}
        void main(){ STIPPLE_CUT(veil * (0.55 + 0.45 * dot(vUv, vUv))) gl_FragColor = vec4(veilColor, 1.0); }`,
      }),
      ),
      );
      cloudVeil.frustumCulled = false;
      cloudVeil.renderOrder = 20;
      scene.add(cloudVeil);
      /** The veil hangs 60 m ahead of the camera, filling the view: behind your own jet, in front of the rest. */
      function placeVeil() {
      const d = 60;
      const hh = d * Math.tan((camera.fov * Math.PI) / 360) * 1.05;
      cloudVeil.position.copy(camera.position).addScaledVector(camera.getWorldDirection(tmpVeil), d);
      cloudVeil.quaternion.copy(camera.quaternion);
      cloudVeil.scale.set(hh * camera.aspect, hh, 1);
      }
      const tmpVeil = new THREE.Vector3();
      /* How deep in cloud a point is: 0 in clear air, 1 inside a puff or shelf core (tightened range). */
      function cloudDepthAt(p) {
      const w = cloudU.wind.value;
      const t = fxU.time.value;
      let best = 0;
      // 1. Check volumetric puffs with a tighter core radius (0.58 * rad) so screen doesn't fog early
      for (let i = 0; i < cloudPuffs.length; i += 4) {
      const coreRad = cloudPuffs[i + 3] * 0.58;
      const dy = p.y - cloudPuffs[i + 1];
      if (dy > coreRad || dy < -coreRad) continue;
      const dx = p.x - cloudPuffs[i] - w.x * t;
      const dz = p.z - cloudPuffs[i + 2] - w.y * t;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) / coreRad;
      if (d < 1) best = Math.max(best, Math.min(1, (1 - d) * 2.2));
      }
      // 2. Check 2D shelves within +/- 55m vertically when inside their solid core
      for (let i = 0; i < cloudDeckShelves.length; i++) {
      const [sx, sy, sz, halfW, halfL, rotY, density] = cloudDeckShelves[i];
      const dy = Math.abs(p.y - sy);
      if (dy > 55) continue;
      const wx = p.x - sx - w.x * t;
      const wz = p.z - sz - w.y * t;
      const ca = Math.cos(rotY);
      const sa = Math.sin(rotY);
      const u = (wx * ca + wz * sa) / halfW;
      const v = (-wx * sa + wz * ca) / halfL;
      const d = Math.hypot(u, v);
      if (d < 0.78) {
      const vertK = 1 - dy / 55;
      const edgeK = d < 0.55 ? 1 : (0.78 - d) / 0.23;
      best = Math.max(best, vertK * edgeK * density);
      }
      }
      return best;
      }
    // ---------------------------------------------------------------- ground mist & hanging fog
    // Two restrained, weather-gated systems matching the game's stipple aesthetic:
    //  1) Faint, wispy upright mist cards (parallel to view plane) over damp hollows and shores:
    //     ragged vertical tendrils that rise, shred upward like the sonic vapour cone, and vanish
    //     cleanly in 4.5-7.5 s. They fade out when viewed straight overhead and only appear in
    //     lowfog, overcast, storm and broken weather (never clear/cumulus/haze/underdeck).
    //  2) Hanging fog blanket reading packed terrain height (depthMap.g) so peaks punch through.
    const MIST_CAP = 36;
    const MIST_BY_BIOME = { temperate: 0.8, tropical: 0.9, autumn: 0.85, arctic: 0.65, desert: 0, mediterranean: 0.3 };
    // Ground mist kept rare: only in lowfog (primary) and a faint hint in storm.
    const MIST_BY_WEATHER = { lowfog: 0.85, storm: 0.28 };
    const mistShrouds = cardBatch(MIST_CAP, {
      parallel: true,
      fragment: `vec2 q = vUv; // x: -1..1 across, y: -1..1 bottom..top
        float t = clamp(q.y * 0.5 + 0.5, 0.0, 1.0);
        // Side-to-side taper so no rectangular card edge ever shows.
        float horiz = 1.0 - smoothstep(0.28, 0.98, abs(q.x));
        // Ragged upward-shredding vapour tendrils (inspired by the sonic shockwave cone).
        float n1 = sin(q.x * 5.2 + vSeed * 19.0 + time * 0.7) * 0.5
                 + sin(q.x * 12.5 - vSeed * 31.0 - time * 1.15) * 0.35
                 + sin(q.x * 23.0 + time * 1.8) * 0.15;
        float topCut = 0.56 + n1 * 0.38;
        float vert = smoothstep(0.0, 0.20, t) * (1.0 - smoothstep(topCut * 0.40, topCut, t));
        float wisps = 0.58 + 0.42 * sin(q.x * 14.0 + t * 5.0 - time * 2.1 + vSeed * 12.0);
        // Fade softly when looking straight down from high altitude so upright cards don't pop.
        float pitchFade = smoothstep(0.14, 0.58, 1.0 - vCamY);
        float nearFade = smoothstep(0.45, 1.4, vDist / max(vSize, 1.0));
        float cov = vLook.a * horiz * vert * wisps * pitchFade * nearFade;
        if (cov < 0.05) discard;
        STIPPLE_CUT(cov)
        vec3 col = mix(vLook.rgb * 0.94, vec3(0.96, 0.98, 1.0), t * 0.45);
        gl_FragColor = vec4(mix(col, fogColor, vFog * 0.72), 1.0);`,
    });
    // Hanging fog blanket: reads ground height from depthMap.g so peaks punch through cleanly.
    const hangFogU = {
      amt: { value: 0 },
      baseY: { value: 180 },
      fogCol: { value: new THREE.Color(0xdce5ee) },
      wind: cloudU.wind,
      depthMap: seaUniforms.depthMap,
      depthUv: seaUniforms.depthUv,
    };
    const hangingFog = (() => {
      const geo = keep(new THREE.InstancedBufferGeometry());
      geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3));
      geo.setIndex([0, 2, 1, 0, 3, 2]);
      const layerY = new Float32Array([0, 58]);
      geo.setAttribute('layerOff', new THREE.InstancedBufferAttribute(layerY, 1));
      geo.instanceCount = 2;
      const mat = keep(
        new THREE.ShaderMaterial({
          uniforms: { ...fxU, ...hangFogU },
          side: THREE.DoubleSide,
          vertexShader: `attribute float layerOff;
            uniform float baseY; uniform float fogNear; uniform float fogFar; uniform vec3 depthUv;
            varying vec3 vW; varying vec2 vDepthUv; varying float vLayer; varying float vFog;
            void main(){
              vec3 worldPos = vec3(position.x * 16000.0, baseY + layerOff, position.z * 16000.0);
              vec4 mv = viewMatrix * vec4(worldPos, 1.0);
              gl_Position = projectionMatrix * mv;
              vW = worldPos;
              vDepthUv = ((worldPos.xz + depthUv.x) * depthUv.y + 0.5) / depthUv.z;
              vLayer = layerOff;
              vFog = smoothstep(fogNear, fogFar, -mv.z);
            }`,
          fragmentShader: `uniform float amt; uniform vec2 wind; uniform sampler2D depthMap;
            uniform vec3 fogCol; uniform vec3 fogColor; uniform float fogFar; uniform float time;
            varying vec3 vW; varying vec2 vDepthUv; varying float vLayer; varying float vFog;
            ${STIPPLE}
            void main(){
              if (amt < 0.02) discard;
              float dist = length(cameraPosition - vW);
              float vertFade = smoothstep(16.0, 95.0, abs(cameraPosition.y - vW.y));
              float gH = texture2D(depthMap, vDepthUv).g * 1500.0;
              // Fade gently where terrain rises into the hanging fog layer.
              float clearPeak = smoothstep(-25.0, 95.0, vW.y - gH);
              vec2 p = (vW.xz - wind * time * 0.45) * 0.00048 + vec2(vLayer * 0.03, -vLayer * 0.02);
              float n = sin(p.x * 2.3 + p.y * 1.7) * cos(p.y * 2.6 - p.x * 1.4)
                      + 0.45 * sin(p.x * 5.7 - p.y * 4.3 + time * 0.08);
              float patchK = smoothstep(-0.35, 0.72, n);
              float farFade = 1.0 - smoothstep(fogFar * 0.9, fogFar * 1.45, dist);
              float cov = amt * vertFade * clearPeak * patchK * farFade * (vLayer > 1.0 ? 0.42 : 0.72);
              if (cov < 0.05) discard;
              STIPPLE_CUT(cov)
              vec3 col = mix(fogCol * 0.94, vec3(0.95, 0.97, 1.0), vLayer > 1.0 ? 0.35 : 0.12);
              gl_FragColor = vec4(mix(col, fogColor, vFog * 0.7), 1.0);
            }`,
        }),
      );
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      scene.add(mesh);
      return mesh;
    })();
    let wisps = [];
    const mistCol = new THREE.Color();
    const WHITE = new THREE.Color(1, 1, 1);
    // Sporadic rain shafts / virga curtains hanging beneath clouds in suitable weather presets.
    const RAIN_CAP = 20;
    const RAIN_BY_WEATHER = { storm: 1.0, overcast: 0.65, underdeck: 0.45, broken: 0.35 };
    const rainCurtains = cardBatch(RAIN_CAP, {
      parallel: true,
      uniforms: { rainWind: { value: cloudU.wind.value, type: 'vec2' } },
      fragment: `vec2 q = vUv; // x: -1..1 across, y: -1..1 bottom..top
        float t = clamp(q.y * 0.5 + 0.5, 0.0, 1.0);
        // Slant the falling curtain slightly in the direction of the wind.
        float slant = clamp(rainWind.x * 0.012, -0.35, 0.35) * (1.0 - t);
        float qx = q.x - slant;
        float horiz = 1.0 - smoothstep(0.22, 0.96, abs(qx));
        // Softly flared bottom (microburst / splashout feel) and crisp top joining the cloud base.
        float flare = 1.0 + (1.0 - t) * 0.35;
        float edge = 1.0 - smoothstep(0.18 * flare, 0.92 * flare, abs(qx));
        float vert = smoothstep(0.0, 0.16, t) * (1.0 - smoothstep(0.86, 1.0, t));
        // Falling wind-driven rain streaks scrolling downward.
        float streaks = 0.52
                      + 0.28 * sin(qx * 26.0 + t * 9.0 + time * 11.0 + vSeed * 21.0)
                      + 0.20 * sin(qx * 48.0 - t * 14.0 + time * 16.5 - vSeed * 13.0);
        float wisps = 0.72 + 0.28 * sin(qx * 8.0 + vSeed * 17.0 - time * 1.4);
        float pitchFade = smoothstep(0.12, 0.52, 1.0 - vCamY);
        float nearFade = smoothstep(0.35, 1.2, vDist / max(vSize, 1.0));
        float cov = vLook.a * max(horiz, edge * 0.85) * vert * streaks * wisps * pitchFade * nearFade;
        if (cov < 0.04) discard;
        STIPPLE_CUT(cov)
        vec3 col = mix(vLook.rgb * 0.78, vec3(0.82, 0.86, 0.92), 0.35 + t * 0.15);
        gl_FragColor = vec4(mix(col, fogColor, vFog * 0.78), 1.0);`,
    });
    let rainShafts = [];
    const rainCol = new THREE.Color();
    function updateRain(dt) {
      const wId = activeWeather ? activeWeather.id : '';
      const wGain = RAIN_BY_WEATHER[wId] || 0;
      const on = sortie && prefs.quality !== 'low' && wGain > 0;
      if (!on) {
        rainShafts = [];
        rainCurtains.count = 0;
        return;
      }
      const cam = camera.position;
      const wx = cloudU.wind.value.x;
      const wz = cloudU.wind.value.y;
      const ceilY = Math.max(850, weatherLook.ceilingY || 1450);
      const want = Math.max(3, Math.round(RAIN_CAP * wGain));
      // Advance existing shafts with the wind and retire expired or distant ones.
      for (let i = rainShafts.length - 1; i >= 0; i--) {
        const s = rainShafts[i];
        s.age += dt;
        s.x += wx * dt;
        s.z += wz * dt;
        if (s.age >= s.life || Math.hypot(s.x - cam.x, s.z - cam.z) > 12500) {
          rainShafts.splice(i, 1);
        }
      }
      // Sporadically spawn new rain shafts under clouds around the camera.
      if (rainShafts.length < want && Math.random() < Math.min(1, dt * 1.4)) {
        const a = Math.random() * Math.PI * 2;
        const d = 1400 + Math.random() * 6800;
        const rx = cam.x + Math.cos(a) * d;
        const rz = cam.z + Math.sin(a) * d;
        const gY = groundAt(rx, rz);
        const topY = Math.max(gY + 520, ceilY - 80 + Math.random() * 140);
        const h = Math.max(420, topY - gY);
        const hw = 240 + Math.random() * 360;
        rainShafts.push({
          x: rx,
          y: gY + h * 0.5,
          z: rz,
          hw,
          hh: h * 0.52,
          age: 0,
          life: 10 + Math.random() * 10,
          seed: Math.random(),
          alpha: (0.28 + Math.random() * 0.28) * wGain,
        });
      }
      rainCol.copy(scene.fog.color).lerp(new THREE.Color(0.68, 0.72, 0.78), 0.45);
      let n = 0;
      for (const s of rainShafts) {
        if (n >= RAIN_CAP) break;
        const u = s.age / s.life;
        const env = Math.sin(clamp(u, 0, 1) * Math.PI);
        const a = s.alpha * Math.pow(env, 0.6);
        if (a < 0.02) continue;
        const o3 = n * 3;
        const o4 = n * 4;
        rainCurtains.centre[o3] = s.x;
        rainCurtains.centre[o3 + 1] = s.y;
        rainCurtains.centre[o3 + 2] = s.z;
        rainCurtains.info[o4] = s.hw;
        rainCurtains.info[o4 + 1] = s.hh;
        rainCurtains.info[o4 + 2] = 0.85;
        rainCurtains.info[o4 + 3] = s.seed;
        rainCurtains.look[o4] = rainCol.r;
        rainCurtains.look[o4 + 1] = rainCol.g;
        rainCurtains.look[o4 + 2] = rainCol.b;
        rainCurtains.look[o4 + 3] = a;
        n++;
      }
      rainCurtains.count = n;
      rainCurtains.upload();
    }

    function updateMist(dt) {
      const wId = activeWeather ? activeWeather.id : '';
      const wGain = MIST_BY_WEATHER[wId] || 0;
      const amount = sortie && prefs.quality !== 'low' ? (sortie.mist || 0) * wGain : 0;
      // Keep hanging fog strictly for lowfog sorties so skies stay crisp in other weather.
      const hangAmt = prefs.quality !== 'low' && wId === 'lowfog' ? 0.72 : 0;
      hangFogU.amt.value = hangAmt * (amount > 0 ? 1 : 0.35);
      hangFogU.baseY.value = 185;
      hangFogU.fogCol.value.copy(scene.fog.color).lerp(WHITE, 0.48);
      hangingFog.visible = hangFogU.amt.value > 0.02;
      if (!amount) {
        wisps = [];
        mistShrouds.count = 0;
        return;
      }
      const cam = camera.position;
      if (state !== 'paused') {
        const want = Math.round(MIST_CAP * Math.min(1, amount) * clamp(1.15 - (cam.y - groundAt(cam.x, cam.z)) / 1400, 0, 1));
        camera.getWorldDirection(tmpVeil);
        for (let tries = 0; tries < 6 && wisps.length < want; tries++) {
          const d = 160 + Math.random() * 2100;
          const a = Math.random() * Math.PI * 2;
          const x = cam.x + tmpVeil.x * d * 0.7 + Math.cos(a) * d * 0.7;
          const z = cam.z + tmpVeil.z * d * 0.7 + Math.sin(a) * d * 0.7;
          const g = heightAt(x, z);
          const around = (heightAt(x + 250, z) + heightAt(x - 250, z) + heightAt(x, z + 250) + heightAt(x, z - 250)) / 4;
          if (!(g < -25 ? Math.random() < 0.04 : g < 50 || g - around < -14)) continue;
          wisps.push({ x, y: Math.max(0, g) + 18 + Math.random() * 14, z, vy: 5 + Math.random() * 7, age: 0, life: 4.5 + Math.random() * 3.0, w: 68 + Math.random() * 88, h: 32 + Math.random() * 38, seed: Math.random(), peak: 0.28 + Math.random() * 0.16 });
        }
        const wind = cloudU.wind.value;
        for (const w of wisps) {
          w.age += dt;
          w.y += w.vy * dt;
          w.x += wind.x * 0.3 * dt;
          w.z += wind.y * 0.3 * dt;
        }
        wisps = wisps.filter((w) => w.age < w.life && Math.abs(w.x - cam.x) < 3000 && Math.abs(w.z - cam.z) < 3000);
      }
      mistCol.copy(scene.fog.color).lerp(WHITE, 0.56);
      let n = 0;
      for (const w of wisps) {
        const k = w.age / w.life;
        // Fast fade-in, swift upward dissipation all the way to zero.
        const env = Math.sin(Math.min(1, k) * Math.PI) * (1 - k * 0.35);
        mistShrouds.centre.set([w.x, w.y, w.z], n * 3);
        mistShrouds.info.set([w.w * (1 + k * 0.45), w.h * (0.9 + k * 0.55), 0, w.seed], n * 4);
        mistShrouds.look.set([mistCol.r, mistCol.g, mistCol.b, w.peak * env], n * 4);
        n++;
      }
      mistShrouds.count = n;
      mistShrouds.upload();
    }

    // ---------------------------------------------------------------- terrain
    // The ground is a seeded height grid. groundAt() interpolates the same triangles the mesh
    // is built from, so collisions match what you see. Each sortie's terrain is one of six
    // archetypes, picked to suit the contract (naval work gets more water), and sometimes
    // runs into a second one across the map: mountains down to coastal cliffs, say.
    const T_HALF = 14000;
    let T_SEGS = 190;
    let heights = null;
    let terrain = null;
    let terrainSpec = null; // { type, mix } of the terrain on show
    let forestAt = null; // forest cover (0..1) for the terrain on show
    let treeLineAt = 640; // the height above which no tree grows, for the terrain on show
    let debugRoadPts = []; // ?debug only: the road samples of the theatre on show
    let openWater = null; // per grid point: 1 where ships can reach from the open sea
    const SEA_FLOOR = -70;
    const smooth01 = (t) => t * t * (3 - 2 * t);
    const sstep = (a, b, x) => smooth01(clamp((x - a) / (b - a), 0, 1));
    const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    function valueNoise(seed) {
      const r = rng(seed);
      const perm = new Uint8Array(512);
      const vals = new Float32Array(256);
      for (let i = 0; i < 256; i++) {
        perm[i] = i;
        vals[i] = r();
      }
      for (let i = 255; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [perm[i], perm[j]] = [perm[j], perm[i]];
      }
      for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
      const at = (x, y) => vals[perm[(x & 255) + perm[y & 255]]];
      const noise = (x, y) => {
        const xi = Math.floor(x);
        const yi = Math.floor(y);
        const tx = smooth01(x - xi);
        const ty = smooth01(y - yi);
        return lerp(lerp(at(xi, yi), at(xi + 1, yi), tx), lerp(at(xi, yi + 1), at(xi + 1, yi + 1), tx), ty);
      };
      // Four octaves: about 0.47 on average, between 0 and 0.94.
      return (x, y) => {
        let sum = 0;
        let amp = 0.5;
        let f = 1;
        for (let o = 0; o < 4; o++) {
          sum += noise(x * f, y * f) * amp;
          amp *= 0.5;
          f *= 2.03;
        }
        return sum;
      };
    }
    /** A rounded island rising from the sea floor (the Saltglass shape). -Infinity outside it. */
    function islandBump(is, x, z, noise) {
      const d = Math.hypot(x - is.x, z - is.z) / is.rad;
      if (d >= 1.25) return -Infinity;
      const fall = 1 - clamp((d - 0.15) / 1.1, 0, 1);
      return smooth01(fall) * is.peak * (0.45 + 0.75 * noise) - 40 * (1 - fall);
    }

    /**
     * Reusable branching fracture / finger network (shared by River Canyons and Mediterranean
     * Mountains). Returns a function giving 0 deep inside a fracture floor up to 1 on open plateau.
     */
    function makeFractures(r, warpNoise, jagNoise, { trunks = 2, branches = 5, baseW = 190, wallW = 580, warpAmp = 1400, jagAmp = 240 } = {}) {
      const segs = [];
      const addSeg = (ax, az, bx, bz, w0, w1, depth) => segs.push({ ax, az, bx, bz, dx: bx - ax, dz: bz - az, len2: Math.max(1, (bx - ax) ** 2 + (bz - az) ** 2), w0, w1, depth });
      const grow = (x, z, ang, len, w, depth, splits) => {
        const steps = depth === 0 ? 4 : 2;
        let cx = x;
        let cz = z;
        let ca = ang;
        for (let i = 0; i < steps; i++) {
          const stepLen = len / steps;
          ca += (r() - 0.5) * (depth === 0 ? 0.55 : 0.48);
          const nx = cx + Math.sin(ca) * stepLen;
          const nz = cz + Math.cos(ca) * stepLen;
          const nw = w * (depth === 0 ? 0.94 : 0.78);
          addSeg(cx, cz, nx, nz, w, nw, depth);
          if (splits > 0 && (depth === 0 || i === 0)) {
            const side = r() < 0.5 ? -1 : 1;
            const bAng = ca + side * (0.58 + r() * 0.52);
            grow(nx, nz, bAng, len * (0.42 + r() * 0.25), nw * 0.68, depth + 1, splits - 1);
            if (depth === 0 && r() < 0.55) {
              grow(nx, nz, ca - side * (0.52 + r() * 0.55), len * (0.34 + r() * 0.22), nw * 0.6, depth + 1, Math.max(0, splits - 2));
            }
          }
          cx = nx;
          cz = nz;
          w = nw;
        }
      };
      const baseAng = r() * Math.PI * 2;
      for (let t = 0; t < trunks; t++) {
        const a = baseAng + t * (1.1 + r() * 0.9);
        const startD = t === 0 ? 11500 : 8800;
        const off = (r() * 2 - 1) * 2400;
        const sx = -Math.sin(a) * startD + Math.cos(a) * off;
        const sz = -Math.cos(a) * startD - Math.sin(a) * off;
        grow(sx, sz, a, startD * 2.0, baseW * (t ? 0.85 : 1), 0, Math.min(branches, t ? 2 : 3));
      }
      return (x, z) => {
        const wx = x + (warpNoise(x / 3600, z / 3600) - 0.47) * warpAmp;
        const wz = z + (warpNoise(z / 3600 + 7.1, x / 3600 - 3.4) - 0.47) * warpAmp;
        const jag = (jagNoise(x / 460, z / 460) - 0.47) * jagAmp;
        let best = 1.0;
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i];
          const t = clamp(((wx - s.ax) * s.dx + (wz - s.az) * s.dz) / s.len2, 0, 1);
          const d = Math.hypot(wx - (s.ax + s.dx * t), wz - (s.az + s.dz * t)) + jag;
          const floor = lerp(s.w0, s.w1, t);
          const wall = wallW * (s.depth === 0 ? 1 : 0.72);
          const v = d <= floor ? 0 : d >= floor + wall ? 1 : (d - floor) / wall;
          if (v < best) best = v;
        }
        return best;
      };
    }

    // Each archetype's make(c) returns a height function h(x, z) in metres (sea level 0).
    // c.r is its own random stream, c.noise(k) a noise field, c.dir a unit direction shared
    // with the blend (the coast's sea lies that way) and c.coastAt where the coastline runs.
    // water: rough share of the operation area under water, used to match terrain to contracts.
    const TERRAINS = {
      islands: {
        name: 'Islands',
        water: 0.75,
        snow: 520,
        make(c) {
          // Same draws as the original generator, so old seeds keep their islands.
          const fbm = c.noise(11);
          const list = [];
          const n = 7 + Math.floor(c.r() * 4);
          for (let i = 0; i < n; i++) list.push({ x: (c.r() * 2 - 1) * 8500, z: (c.r() * 2 - 1) * 8500, rad: 900 + c.r() * 1700, peak: 180 + c.r() * 700 });
          return (x, z) => {
            const noise = fbm(x / 1400, z / 1400);
            let h = SEA_FLOOR;
            for (const is of list) h = Math.max(h, islandBump(is, x, z, noise));
            return h;
          };
        },
      },
      basin: {
        name: 'Water basin',
        water: 0.4,
        snow: 950,
        make(c) {
          const r = c.r;
          const wob = c.noise(21);
          const ridge = c.noise(22);
          const fine = c.noise(23);
          const meander = c.noise(24);
          const cx = (r() * 2 - 1) * 1200;
          const cz = (r() * 2 - 1) * 1200;
          const R = 6200 + r() * 1300;
          const rim = 480 + r() * 420; // hills rising to low mountains all round
          const isles = [];
          for (let i = 2 + Math.floor(r() * 3); i > 0; i--) {
            const a = r() * Math.PI * 2;
            const d = R * (0.2 + r() * 0.45);
            isles.push({ x: cx + Math.cos(a) * d, z: cz + Math.sin(a) * d, rad: 280 + r() * 420, peak: 50 + r() * 170 });
          }
          // A river cuts through the hills from the lake to the open sea, deep enough for ships.
          // It runs away from any blended-in terrain (c.out), give or take 35 degrees.
          const ra = Math.atan2(c.dir.x * c.out, c.dir.z * c.out) + (r() * 2 - 1) * 0.6;
          const o = { x: Math.sin(ra), z: Math.cos(ra) };
          const half = 200 + r() * 70;
          return (x, z) => {
            const d = Math.hypot(x - cx, z - cz) / R + (wob(x / 3200, z / 3200) - 0.47) * 0.5;
            let h;
            if (d < 1) {
              h = lerp(-6, SEA_FLOOR, sstep(1, 0.88, d));
              const noise = fine(x / 1400, z / 1400);
              for (const is of isles) h = Math.max(h, islandBump(is, x, z, noise));
            } else {
              const rd = sstep(0.4, 1, 1 - Math.abs((2 * ridge(x / 2600, z / 2600)) / 0.94 - 1));
              h = 3 + sstep(1, 1.35, d) * rim * (0.3 + 0.7 * rd) + (fine(x / 450, z / 450) - 0.47) * 30;
            }
            const px = x - cx;
            const pz = z - cz;
            const t = px * o.x + pz * o.z;
            if (t > R * 0.6) {
              const cl = (meander(t / 2500, 3.7) - 0.47) * 1800 * sstep(R * 0.6, R * 1.1, t);
              const dist = Math.abs(-px * o.z + pz * o.x - cl);
              if (dist < half + 500) h = Math.min(h, lerp(-30, Math.max(h, -30), sstep(half, half + 500, dist)));
            }
            return h;
          };
        },
      },
      coast: {
        name: 'Coastal cliffs',
        water: 0.45,
        snow: 520,
        make(c) {
          const r = c.r;
          const wob = c.noise(31);
          const wob2 = c.noise(32);
          const cove = c.noise(33);
          const hills = c.noise(34);
          const rough = c.noise(35);
          const cliffH = 110 + r() * 150;
          const hillH = 160 + r() * 220;
          // A few rocky islets off the cliffs.
          const isles = [];
          for (let i = 3 + Math.floor(r() * 3); i > 0; i--) {
            const along = (r() * 2 - 1) * 8000;
            const out = c.coastAt + 900 + r() * 2200;
            isles.push({ x: c.dir.x * out - c.dir.z * along, z: c.dir.z * out + c.dir.x * along, rad: 260 + r() * 380, peak: 70 + r() * 110 });
          }
          return (x, z) => {
            // s: how far out to sea (negative inland), with a ragged coastline.
            const s = x * c.dir.x + z * c.dir.z - c.coastAt + (wob(x / 2600, z / 2600) - 0.47) * 2600 + (wob2(x / 700, z / 700) - 0.47) * 500;
            if (s > 0) {
              let h = lerp(-18, SEA_FLOOR, sstep(0, 700, s));
              const noise = rough(x / 500, z / 500);
              for (const is of isles) h = Math.max(h, islandBump(is, x, z, noise));
              return h;
            }
            const d = -s;
            const cliff = cliffH * (0.2 + 0.8 * sstep(0.32, 0.58, cove(x / 2400, z / 2400))); // coves drop to beaches
            return 4 + cliff * sstep(0, 170, d) + hillH * hills(x / 1900, z / 1900) * sstep(400, 4200, d);
          };
        },
      },
      mountains: {
        name: 'Mountains',
        water: 0.03,
        snow: 1000,
        make(c) {
          const r = c.r;
          const ridge = c.noise(41);
          const mask = c.noise(42);
          const fine = c.noise(43);
          const warp = c.noise(44);
          const peak = 1050 + r() * 300;
          const sc = 3400 + r() * 900;
          return (x, z) => {
            const wx = x + (warp(x / 5000, z / 5000) - 0.47) * 2600;
            const wz = z + (warp(z / 5000 + 9.3, x / 5000 + 4.1) - 0.47) * 2600;
            // Ridged noise: sharp crests where the field crosses its middle, broad valleys elsewhere.
            const rd = sstep(0.45, 1, 1 - Math.abs(2 * ridge(wx / sc, wz / sc) / 0.94 - 1));
            const m = 0.3 + 0.7 * sstep(0.28, 0.62, mask(x / 7000, z / 7000));
            return 45 + peak * rd * rd * m + 120 * fine(x / 700, z / 700) * (0.25 + rd);
          };
        },
      },
      canyon: {
        name: 'River canyons',
        water: 0.08,
        snow: 1700,
        bands: true,
        make(c) {
          const r = c.r;
          const top = c.noise(51);
          const jag = c.noise(52);
          const mesa = c.noise(53);
          const warp = c.noise(54);
          // Deep branching fracture canyons & finger tributaries carved into a high plateau.
          const plateau = 780 + r() * 380;
          const frac = makeFractures(r, warp, jag, { trunks: 2, branches: 3, baseW: 165, wallW: 540, warpAmp: 1500, jagAmp: 260 });
          return (x, z) => {
            const rim = plateau + (top(x / 1600, z / 1600) - 0.47) * 300 + sstep(0.6, 0.66, mesa(x / 2200, z / 2200)) * 220;
            const k = frac(x, z);
            return k <= 0 ? -16 : k >= 1 ? rim : lerp(-16, rim, Math.pow(k, 0.72));
          };
        },
      },
      fjords: {
        name: 'Fjords',
        water: 0.28,
        snow: 1100,
        make(c) {
          const r = c.r;
          const ridge = c.noise(71);
          const fine = c.noise(72);
          const jag = c.noise(73);
          const warp = c.noise(74);
          const peak = 820 + r() * 280;
          // Deep branching fracture/finger network carved down into flooded coastal inlets.
          const frac = makeFractures(r, warp, jag, { trunks: 2, branches: 3, baseW: 210, wallW: 920, warpAmp: 1900, jagAmp: 220 });
          return (x, z) => {
            const s = x * c.dir.x + z * c.dir.z - c.coastAt * 0.75 + (warp(x / 2800, z / 2800) - 0.47) * 2600;
            const k = frac(x, z);
            const rd = sstep(0.32, 1, 1 - Math.abs((2 * ridge(x / 2400, z / 2400)) / 0.94 - 1));
            const landH = 26 + peak * Math.pow(k, 0.85) * (0.45 + 0.55 * rd) + (fine(x / 650, z / 650) - 0.47) * 90;
            if (s > 0) {
              const seaCut = lerp(-4, SEA_FLOOR, sstep(0, 1400, s));
              if (k <= 0.25) return seaCut;
              return Math.max(seaCut, lerp(-28, landH * 0.55, sstep(0.25, 0.9, k)) - s * 0.14);
            }
            return k <= 0.04 ? lerp(-24, landH, k / 0.04) : landH;
          };
        },
      },
      massif: {
        name: 'Massif',
        water: 0.03,
        snow: 1320,
        make(c) {
          const r = c.r;
          const flowN = c.noise(81);
          const crossN = c.noise(82);
          const maskN = c.noise(83);
          const warpN = c.noise(84);
          const fineN = c.noise(85);
          // Clustered tectonic shatter ridges: aligned flow spines intersected by skewed fracture
          // ridges that pinch upward into sharp alpine peaks (Monte Grappa / Dolomites feel).
          const a = r() * Math.PI;
          const ca = Math.cos(a), sa = Math.sin(a);
          const b = a + 0.68 + r() * 0.42;
          const cb = Math.cos(b), sb = Math.sin(b);
          const peak = 1180 + r() * 280;
          // 1-2 natural sunken valley lakes using the REAL sea plane (-14 m) — zero floating discs.
          const lakes = [];
          const ln = 1 + Math.floor(r() * 2);
          for (let i = 0; i < ln; i++) {
            lakes.push({ x: (r() * 2 - 1) * 5600, z: (r() * 2 - 1) * 5600, rad: 460 + r() * 340, stretch: 0.62 + r() * 0.35 });
          }
          const ridge = (v) => Math.pow(sstep(0.24, 0.99, 1 - Math.abs((2 * v) / 0.94 - 1)), 1.3);
          return (x, z) => {
            const wx = x + (warpN(x / 4200, z / 4200) - 0.47) * 1900;
            const wz = z + (warpN(z / 4200 + 6.3, x / 4200 - 4.1) - 0.47) * 1900;
            const u = wx * ca - wz * sa;
            const v = wx * sa + wz * ca;
            const cu = wx * cb - wz * sb;
            const cv = wx * sb + wz * cb;
            const rd1 = ridge(flowN(u / 4200, v / 1550));
            const rd2 = ridge(crossN(cu / 3600, cv / 2000));
            // Ridges flow together and spike sharply where fracture crests intersect.
            const shatter = Math.max(rd1, rd2 * 0.84) + rd1 * rd2 * 0.62;
            const env = 0.25 + 0.75 * sstep(0.24, 0.68, maskN(x / 6800, z / 6800));
            let h = 38 + peak * shatter * env * 0.78 + (fineN(x / 680, z / 680) - 0.47) * 75;
            for (const lk of lakes) {
              const lx = (x - lk.x) * ca - (z - lk.z) * sa;
              const lz = ((x - lk.x) * sa + (z - lk.z) * ca) / lk.stretch;
              const d = Math.hypot(lx, lz) / lk.rad;
              if (d < 1.8) h = lerp(-16, h, sstep(0.55, 1.8, d));
            }
            return h;
          };
        },
      },
      flatlands: {
        name: 'Flatlands',
        water: 0.06,
        snow: 520,
        make(c) {
          const roll = c.noise(61);
          const fine = c.noise(62);
          const lake = c.noise(63);
          return (x, z) => {
            const h = 22 + 70 * roll(x / 4200, z / 4200) + 26 * (fine(x / 900, z / 900) - 0.47);
            const lk = lake(x / 2300, z / 2300);
            return lk < 0.3 ? lerp(h, -14, sstep(0.3, 0.22, lk)) : h;
          };
        },
      },
    };
    // Which archetypes suit each contract (weights), and which can run into which.
    // Islands are high-water, low-ground: right for naval work, wrong for ground strikes.
    const TERRAIN_FOR = {
      sweep: { mountains: 2, massif: 2, canyon: 2, fjords: 1, flatlands: 2, coast: 1, islands: 1 },
      intercept: { coast: 3, fjords: 2, islands: 2, basin: 2 },
      strike: { flatlands: 3, mountains: 2, massif: 2, canyon: 2, coast: 1 },
      escort: { flatlands: 2, massif: 2, canyon: 2, fjords: 1, mountains: 1, coast: 1, islands: 1 },
      shipping: { islands: 3, basin: 3, coast: 2, fjords: 2 },
      bounty: { mountains: 3, massif: 3, canyon: 2, fjords: 1, coast: 1, flatlands: 1 },
      leviathan: { coast: 2, fjords: 2, flatlands: 1, basin: 1, islands: 1 },
      bastion: { islands: 2, basin: 2, coast: 2 },
      wraith: { mountains: 2, massif: 3, canyon: 2, fjords: 1, coast: 1 },
    };
    const TERRAIN_MIX = {
      islands: ['basin', 'coast', 'fjords'],
      basin: ['islands', 'mountains', 'flatlands'],
      coast: ['mountains', 'flatlands', 'canyon', 'fjords'],
      mountains: ['coast', 'canyon', 'flatlands', 'massif'],
      massif: ['mountains', 'flatlands', 'canyon'],
      canyon: ['mountains', 'flatlands', 'massif'],
      fjords: ['coast', 'islands', 'mountains'],
      flatlands: ['mountains', 'canyon', 'coast', 'massif'],
    };
    const WEATHER_TYPES = {
      clear: {
        tint: 0xffffff, skyFade: 0.0, skyDim: 1.0, speed: 24, veil: [0.92, 0.94, 0.97],
        mode: 'cirrus', count: 26,
      },
      cumulus: {
        tint: 0xffffff, skyFade: 0.04, skyDim: 0.98, speed: 32, veil: [0.90, 0.92, 0.95],
        mode: 'cumulus', count: 42,
      },
      broken: {
        tint: 0xe6edf5, skyFade: 0.16, skyDim: 0.94, speed: 44, veil: [0.85, 0.88, 0.92],
        mode: 'strato', count: 54,
      },
      overcast: {
        tint: 0xc8d2de, skyFade: 0.22, skyDim: 0.90, speed: 38, veil: [0.76, 0.80, 0.85],
        mode: 'overcast', gapChance: 0.16, ceilingY: 2450, underCool: 0.65,
      },
      underdeck: {
        tint: 0xbfd0e6, skyFade: 0.05, skyDim: 0.98, speed: 36, veil: [0.70, 0.78, 0.88],
        mode: 'underdeck', gapChance: 0.14, ceilingY: 3520, underCool: 0.9,
        horizonBand: 0.95, sunElev: 0.11,
      },
      storm: {
        tint: 0xb6c3d1, skyFade: 0.55, skyDim: 0.72, speed: 62, veil: [0.70, 0.75, 0.81],
        mode: 'thunder', count: 48, ceilingY: 2100, underCool: 0.5,
      },
      haze: {
        tint: 0xf4e3c8, skyFade: 0.26, skyDim: 0.93, speed: 20, veil: [0.91, 0.85, 0.75],
        mode: 'haze', count: 34,
      },
      lowfog: {
        tint: 0xdce5ee, skyFade: 0.34, skyDim: 0.88, speed: 14, veil: [0.84, 0.88, 0.92],
        mode: 'fogbank', count: 46,
      },
    };

    const BIOME_WEATHERS = {
      temperate: ['cumulus', 'cumulus', 'broken', 'overcast', 'underdeck', 'clear'],
      tropical:  ['cumulus', 'cumulus', 'storm', 'broken', 'clear'],
      desert:    ['clear', 'haze'],
      autumn:    ['cumulus', 'cumulus', 'broken', 'overcast', 'underdeck', 'clear', 'lowfog'],
      arctic:    ['overcast', 'underdeck', 'broken', 'clear', 'clear'],
      mediterranean: ['clear', 'clear', 'cumulus', 'haze', 'underdeck'],
    };


    function pickWeather(spec, seed, storm = false) {
      if (storm) return { id: 'storm', ...WEATHER_TYPES.storm };
      const biomeId = (spec && spec.biome) || 'temperate';
      let pool = BIOME_WEATHERS[biomeId] || ['cumulus', 'broken', 'clear'];
      if (spec && (spec.type === 'mountains' || spec.type === 'canyon')) {
        pool = pool.filter((w) => w !== 'lowfog');
      }
      const r = rng((seed ^ 0x5bd1e995) >>> 0);
      const id = pool[Math.floor(r() * pool.length)];
      return { id, ...WEATHER_TYPES[id] };
    }


    const NAVAL = new Set(['shipping', 'bastion']); // need a long stretch of open water
    // Biomes: a palette, trees, snow line and water colour laid over any terrain shape.
    // Temperate is the theatre's own look. snow scales the terrain's snow line; forest is
    // the noise band that turns into woodland (higher means less of it).
    const BIOMES = {
      temperate: { name: '' },
      tropical: { name: 'Tropical', land: ['#eadcab', '#4d9a3c', '#357a30', '#6c785a', '#e8ecef'], tree: 0x2f7a32, trees: 'crowns', forest: [0.46, 0.52], snow: 1.3, shallow: 0x38cbbd },
      mediterranean: { name: 'Mediterranean', land: ['#e8d4a4', '#7a8f45', '#556c33', '#b8ae99', '#f2ede4'], tree: 0x2f4d26, floor: 0x566834, treeCols: [0x2f4d26, 0x3f6130, 0x254020, 0x516c35], trees: 'mixed', forest: [0.45, 0.54], snow: 1.75, sea: 0x16558f, shallow: 0x35c0cc, pineEverywhere: true },
      desert: { name: 'Desert', land: ['#e8d4a2', '#d2b27a', '#bb945e', '#a47c5c', '#f2e8d4'], tree: 0x707040, trees: 'crowns', forest: [0.66, 0.7], snow: 1.8, shallow: 0x4cc6b2 },
      autumn: { name: 'Autumn', land: ['#d2c290', '#8e8a4c', '#6e6438', '#7a7068', '#e6eaee'], tree: 0x985a30, floor: 0x5f5a32, treeCols: [0x985a30, 0xa8863e, 0x7a4028, 0x55653a], forest: [0.52, 0.58] },
      arctic: { name: 'Arctic', land: ['#c4ced3', '#8c9b92', '#74837b', '#72767d', '#f3f6f9'], tree: 0x22382c, trees: 'cones', forest: [0.55, 0.6], snow: 0.55, sea: 0x1b3346, shallow: 0x3f7f8c },
    };
    // Cohesive biome ↔ terrain matrix: each terrain only rolls biomes that suit its geography.
    // Mediterranean is exclusively paired with Massif (optionally blending down into flatlands).
    const TERRAIN_BIOMES = {
      islands: { tropical: 3, temperate: 2, arctic: 1 },
      basin: { temperate: 3, tropical: 2, autumn: 2, arctic: 1 },
      coast: { temperate: 3, tropical: 2, autumn: 2, arctic: 1 },
      flatlands: { temperate: 3, autumn: 2, arctic: 1, desert: 1 },
      mountains: { temperate: 3, autumn: 2, arctic: 2, desert: 1 },
      canyon: { desert: 4, autumn: 2 },
      fjords: { arctic: 3, temperate: 2, autumn: 2 },
      massif: { mediterranean: 1 },
    };
    const BIOMES_FOR = [
      { temperate: 3, tropical: 3, mediterranean: 2, autumn: 1, desert: 1 },
      { desert: 3, mediterranean: 2, temperate: 2, autumn: 2 },
      { arctic: 3, temperate: 2, autumn: 1 },
    ];
    const biomeOf = (spec) => BIOMES[(spec && spec.biome) || 'temperate'] || BIOMES.temperate;
    // Farmland on the low, gentle, open ground: how much of it is farmed, how high the fields go,
    // how patchy it is (desert plots are rare, like irrigated ground), the hedgerow shade, and
    // six crop tints laid over the land colour.
    const FIELDS = {
      temperate: { amount: 1, top: 520, patch: [0.36, 0.5], hedge: 0.7, tints: [[1, 1, 1], [1.12, 1.1, 0.95], [0.84, 0.93, 0.8], [1.34, 1.18, 0.72], [0.93, 0.79, 0.63], [1.05, 1.13, 0.9]] },
      mediterranean: { amount: 0.9, top: 460, patch: [0.40, 0.54], hedge: 0.82, tints: [[1, 1, 1], [1.18, 1.12, 0.84], [0.82, 0.92, 0.72], [1.26, 1.06, 0.72], [0.98, 0.88, 0.68], [0.88, 0.96, 0.74]] },
      autumn: { amount: 1, top: 520, patch: [0.36, 0.5], hedge: 0.68, tints: [[1, 1, 1], [1.26, 1.08, 0.7], [0.88, 0.74, 0.56], [1.12, 0.98, 0.8], [0.93, 0.96, 0.82], [1.36, 1.15, 0.74]] },
      tropical: { amount: 0.85, top: 480, patch: [0.34, 0.48], hedge: 0.84, tints: [[1, 1, 1], [0.85, 1, 0.82], [1.14, 1.14, 0.86], [1.05, 1.18, 0.95], [0.96, 0.86, 0.7], [1.2, 1.24, 1]] },
      desert: { amount: 0.7, top: 45, patch: [0.6, 0.66], hedge: 0.86, tints: [[1, 1, 1], [0.62, 0.92, 0.55], [0.7, 0.95, 0.6], [0.92, 0.85, 0.7], [0.56, 0.82, 0.5], [1.05, 1, 0.9]] },
      arctic: { amount: 0, top: 0, patch: [1, 1], hedge: 1, tints: [[1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1]] },
    };
    function weighted(r, table) {
      const list = Object.entries(table);
      let x = r() * list.reduce((a, [, w]) => a + w, 0);
      for (const [id, w] of list) if ((x -= w) < 0) return id;
      return list[list.length - 1][0];
    }
    function pickBiome(r, act, type) {
      const allowed = TERRAIN_BIOMES[type];
      if (!allowed) return weighted(r, BIOMES_FOR[clamp(act, 0, 2)]);
      const actWeights = BIOMES_FOR[clamp(act, 0, 2)];
      const table = {};
      for (const [id, w] of Object.entries(allowed)) {
        if (actWeights[id]) table[id] = w * actWeights[id];
      }
      return weighted(r, Object.keys(table).length ? table : allowed);
    }
    function pickTerrain(type, seed, act = 0) {
      const r = rng((seed ^ 0x5bd1e995) >>> 0);
      const table = Object.entries(TERRAIN_FOR[type] || { islands: 1 });
      let x = r() * table.reduce((a, [, w]) => a + w, 0);
      let primary = table[0][0];
      for (const [id, w] of table) {
        primary = id;
        if ((x -= w) < 0) break;
      }
      const biome = pickBiome(r, act, primary);
      let mix = null;
      if (r() < 0.45) {
        mix = biome === 'mediterranean' ? 'flatlands' : pick(r, TERRAIN_MIX[primary]);
      }
      return { type: primary, mix, biome };
    }
    function terrainName(spec) {
      const shape = spec.mix ? `${TERRAINS[spec.type].name} into ${TERRAINS[spec.mix].name.toLowerCase()}` : TERRAINS[spec.type].name;
      const b = biomeOf(spec).name;
      return b ? `${b} ${shape.toLowerCase()}` : shape;
    }

    /** The height function for a terrain spec, before pads and the map edge. */
    function terrainField(seed, spec, pads) {
      const shared = rng(seed + 202);
      const a = shared() * Math.PI * 2;
      const dir = { x: Math.sin(a), z: Math.cos(a) };
      const mixAt = 1200 + shared() * 2200;
      // The coast's sea lies along +dir. As the main terrain the coastline runs near the middle
      // (through the harbour, if there is one) and anything blended in sits inland, on the -dir
      // side; blended in, the coast sits beyond the boundary with its sea at the far edge.
      let coastAt;
      if (spec.type !== 'coast') coastAt = mixAt + 2200 + shared() * 1200;
      else if (pads.length) coastAt = pads[0].x * dir.x + pads[0].z * dir.z + 400;
      else coastAt = (shared() * 2 - 1) * 1500;
      // out: -1 for the main terrain (a blend lies along +dir), +1 for the blended-in one.
      const ctx = (k) => ({ r: rng(seed + k), noise: (j) => valueNoise(seed + j + k), dir, coastAt, out: k ? 1 : -1 });
      const A = TERRAINS[spec.type].make(ctx(0));
      if (!spec.mix) return A;
      const B = TERRAINS[spec.mix].make(ctx(101));
      const sign = spec.type === 'coast' ? -1 : 1;
      const warp = valueNoise(seed + 303);
      return (x, z) => {
        const w = sstep(-1800, 1800, sign * (x * dir.x + z * dir.z) - mixAt + (warp(x / 3000, z / 3000) - 0.47) * 2400);
        return w <= 0 ? A(x, z) : w >= 1 ? B(x, z) : lerp(A(x, z), B(x, z), w);
      };
    }

    /**
     * Build the ground for a seed, theatre and terrain spec ({ type, mix }). Pads ({ x, z, rad,
     * flat }) are flattened to a height, such as the harbour city.
     */
    function buildTerrain(seed, theatre, spec = { type: 'islands', mix: null }, pads = []) {
      if (terrain) {
        scene.remove(terrain);
        terrain.geometry.dispose();
      }
      terrainSpec = spec;
      T_SEGS = prefs.quality === 'low' ? 128 : 190;
      const field = terrainField(seed, spec, pads);
      const erodeWarp = valueNoise(seed + 505);
      const erodeRidge = valueNoise(seed + 606);
      const N = T_SEGS + 1;
      heights = new Float32Array(N * N);
      const cell = (T_HALF * 2) / T_SEGS;
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
          const x = -T_HALF + i * cell;
          const z = -T_HALF + j * cell;
          let hgt = field(x, z);
          if (hgt > 8) {
            const wx = x + (erodeWarp(x / 1800, z / 1800) - 0.47) * 520;
            const wz = z + (erodeWarp((x + 3100) / 1800, (z - 2300) / 1800) - 0.47) * 520;
            const r = 1 - Math.abs(erodeRidge(wx / 900, wz / 900) * 2 - 1);
            hgt += (r * r - 0.35) * 40 * sstep(8, 120, hgt);
          }
          for (const p of pads) {
            const d = Math.hypot(x - p.x, z - p.z) / p.rad;
            if (d < 1.25) hgt = d < 0.8 ? p.flat : lerp(p.flat, hgt, sstep(0.8, 1.25, d));
          }
          // Everything runs down to the sea well beyond the operation area.
          const e = Math.max(Math.abs(x), Math.abs(z));
          if (e > 11200) hgt = lerp(hgt, SEA_FLOOR, sstep(11200, 13600, e));
          heights[j * N + i] = hgt;
        }
      }
      const forest = valueNoise(seed + 404);
      const biome = biomeOf(spec);
      const snow = Math.max(...[spec.type, spec.mix].filter(Boolean).map((t) => TERRAINS[t].snow)) * (biome.snow || 1);
      // Mediterranean spreads pine forest across every elevation up near the crests.
      const treeLine = biome.pineEverywhere ? Math.max(1200, snow - 60) : Math.max(120, Math.min(snow - 140, snow > 1200 ? 1300 : 640));
      treeLineAt = treeLine;
      const [f0, f1] = biome.forest || [0.52, 0.58];
      const maxSteep = biome.pineEverywhere ? 0.78 : 0.62;
      // Forest cover: broader woodland footprint with softer edges
      forestAt = (x, z, y, steep) => {
        if (y <= 6 || y >= treeLine || steep >= maxSteep) return 0;
        if (terrainSpec.type === 'flatlands') {
          const wx = x + Math.sin(z * 0.00042 + 1.3) * 1600;
          const wz = z + Math.cos(x * 0.00042 + 2.7) * 1600;
          const base = forest(wx / 2200, wz / 2200);
          const patch = forest((x + 4100) / 1500, (z - 2900) / 1500);
          return sstep(f0, f1, base * 0.65 + patch * 0.45 - 0.08);
        }
        const wx = x + Math.sin(z * 0.00055 + 1.3) * 1400 + Math.cos(z * 0.0013) * 550;
        const wz = z + Math.cos(x * 0.00055 + 2.7) * 1400 + Math.sin(x * 0.0013) * 550;
        return sstep(f0, f1, forest(wx / 1700, wz / 1700));
      };


      const geo = new THREE.PlaneGeometry(T_HALF * 2, T_HALF * 2, T_SEGS, T_SEGS);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const farm = new Float32Array(pos.count);
      const fieldSpec = FIELDS[spec.biome || 'temperate'] || FIELDS.temperate;
      const pal = (biome.land || theatre.land).map((c) => new THREE.Color(c));
      const seaCol = new THREE.Color(biome.sea || theatre.sea);
      const treeCol = new THREE.Color(biome.floor || biome.tree || theatre.tree).multiplyScalar(0.9); // forest floor
      const bandCol = new THREE.Color(0xa0583a);
      const bands = TERRAINS[spec.type].bands || (spec.mix && TERRAINS[spec.mix].bands);
      const tmp = new THREE.Color();
      const H = (i, j) => heights[clamp(j, 0, T_SEGS) * N + clamp(i, 0, T_SEGS)];
      for (let k = 0; k < pos.count; k++) {
        // PlaneGeometry rows run from -z to +z after the rotation; map back to the grid.
        const x = pos.getX(k);
        const z = pos.getZ(k);
        const i = Math.round((x + T_HALF) / cell);
        const j = Math.round((z + T_HALF) / cell);
        const y = heights[j * N + i];
        pos.setY(k, y);
        const steep = Math.hypot(H(i + 1, j) - H(i - 1, j), H(i, j + 1) - H(i, j - 1)) / (2 * cell);
        const jitter = (forest(x / 300, z / 300) - 0.47) * 0.25;
        if (y < 12) tmp.copy(pal[0]);
        else if (y < 160) tmp.copy(pal[1]).lerp(pal[2], clamp(y / 160 + jitter, 0, 1));
        else if (y < snow) tmp.copy(pal[2]).lerp(pal[3], clamp((y - 160) / (snow - 160) + jitter, 0, 1));
        else tmp.copy(pal[3]).lerp(pal[4], clamp((y - snow) / 200 + jitter, 0, 1));
        if (y > 0) {
          // Cliffs and canyon walls are bare rock, banded in canyon country.
          const rock = sstep(0.45, 0.9, steep);
          if (rock > 0) tmp.lerp(pal[3], rock * (y < snow ? 0.85 : 0.55)); // cliffs show through the snow
          if (bands && rock > 0) tmp.lerp(bandCol, rock * 0.45 * (0.5 + 0.5 * Math.sin(y / 22)));
          const f = forestAt(x, z, y, steep);
          if (f > 0) tmp.lerp(treeCol, f * 0.6);
          // Farmland: low, gentle and open, in broad patches with commons and heath between.
          if (fieldSpec.amount > 0 && y > 10 && y < fieldSpec.top) {
            const patch = sstep(fieldSpec.patch[0], fieldSpec.patch[1], forest(x / 2600 + 31.7, z / 2600 - 17.3));
            farm[k] = fieldSpec.amount * patch * (1 - sstep(0.12, 0.24, steep)) * (1 - sstep(0.02, 0.25, f)) * (1 - sstep(fieldSpec.top * 0.8, fieldSpec.top, y));
          }
        }
        if (y < 0) tmp.lerp(seaCol, clamp(-y / 50, 0, 1));
        colors[k * 3] = tmp.r;
        colors[k * 3 + 1] = tmp.g;
        colors[k * 3 + 2] = tmp.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.setAttribute('farm', new THREE.BufferAttribute(farm, 1));
      fieldU.fieldTint.value = fieldSpec.tints.map((t) => new THREE.Vector3(...t));
      fieldU.fieldHedge.value = fieldSpec.hedge;
      const rs = rng(seed + 909);
      fieldU.fieldSeed.value.set(rs() * 5000, rs() * 5000);
      fieldU.fieldAngle.value = rs() * Math.PI;
      geo.computeVertexNormals();
      const depth = new Uint8Array(N * N * 4);
      const span = SHALLOW_RANGE[1] - SHALLOW_RANGE[0];
      for (let k = 0; k < N * N; k++) {
        depth[k * 4] = Math.round(clamp((-heights[k] - SHALLOW_RANGE[0]) / span, 0, 1) * 255);
        // Pack ground height (0..1500 m) into .g so the hanging fog sheet clears peaks cleanly.
        depth[k * 4 + 1] = Math.round(clamp(heights[k] / 1500, 0, 1) * 255);
      }
      setDepthMap(depth, N, T_HALF);
      // Open water: deeper than 8 m and joined to the sea beyond the map edge (a flood fill
      // from the edge). Ships only sail on it, so a lake needs a river out to the sea.
      openWater = new Uint8Array(N * N);
      const stack = [];
      const visit = (i, j) => {
        if (i < 0 || j < 0 || i > T_SEGS || j > T_SEGS) return;
        const k = j * N + i;
        if (openWater[k] || heights[k] > -8) return;
        openWater[k] = 1;
        stack.push(k);
      };
      for (let k = 0; k <= T_SEGS; k++) {
        visit(k, 0);
        visit(k, T_SEGS);
        visit(0, k);
        visit(T_SEGS, k);
      }
      while (stack.length) {
        const k = stack.pop();
        const i = k % N;
        const j = (k - i) / N;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (di || dj) visit(i + di, j + dj);
      }
      terrain = new THREE.Mesh(geo, terrainMat);
      scene.add(terrain);
    }
    // Ground detail: a small tile of posterised noise (four tones) repeated every 120 m and
    // blown up in square texels, so low passes show texture rather than smooth shading.
    const groundTex = canvasTexture((g, s) => {
      const r = rng(11);
      const grid = Array.from({ length: 8 * 8 }, () => r());
      const at = (x, y) => grid[(((y % 8) + 8) % 8) * 8 + (((x % 8) + 8) % 8)];
      const img = g.createImageData(s, s);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const fx = (x / s) * 8;
          const fy = (y / s) * 8;
          const i = Math.floor(fx);
          const j = Math.floor(fy);
          const tx = fx - i;
          const ty = fy - j;
          const smooth = (at(i, j) * (1 - tx) + at(i + 1, j) * tx) * (1 - ty) + (at(i, j + 1) * (1 - tx) + at(i + 1, j + 1) * tx) * ty;
          const v = smooth * 0.7 + r() * 0.3;
          const tone = [0.76, 0.86, 0.94, 1][Math.min(3, Math.floor(v * 4))];
          const o = (y * s + x) * 4;
          img.data[o] = img.data[o + 1] = img.data[o + 2] = Math.round(tone * 255);
          img.data[o + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
    }, 64);
    groundTex.magFilter = THREE.NearestFilter;
    groundTex.repeat.set((T_HALF * 2) / 120, (T_HALF * 2) / 120);
    // The tile averages about 0.9, so the colour is lifted to keep the palette's brightness.
    const terrainMat = keep(new THREE.MeshLambertMaterial({ vertexColors: true, map: groundTex, color: new THREE.Color(1.11, 1.11, 1.11) }));
    // Fields are laid out in world space: a grid of blocks (turned to a per-sortie angle and
    // gently warped), each split into two to four fields, each with a crop tint, some furrowed,
    // with hedgerows between. The farm mask (per vertex) brings them in through stipple.
    const fieldU = {
      fieldTint: { value: [] },
      fieldSeed: { value: new THREE.Vector2() },
      fieldAngle: { value: 0 },
      fieldHedge: { value: 0.7 },
    };
    for (let i = 0; i < 6; i++) fieldU.fieldTint.value.push(new THREE.Vector3(1, 1, 1));
    const GROUND_GLSL = `uniform vec3 fieldTint[6]; uniform vec2 fieldSeed; uniform float fieldAngle; uniform float fieldHedge;
      varying vec3 vGroundPos; varying float vFarm;
      vec4 fieldHash(vec2 p) {
        vec4 q = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
        q += dot(q, q.wzxy + 33.33);
        return fract((q.xxyz + q.yzzw) * q.zywx);
      }
      vec3 pickTint(float f) {
        if (f < 1.0) return fieldTint[0];
        if (f < 2.0) return fieldTint[1];
        if (f < 3.0) return fieldTint[2];
        if (f < 4.0) return fieldTint[3];
        if (f < 5.0) return fieldTint[4];
        return fieldTint[5];
      }
      // The 4-tone detail tile, sampled at two periods (120 m and about 173 m) and snapped back
      // to its four tones, so it no longer repeats every 120 m. The nearest near-repeat is about
      // 1.5 km off, too far for its 2 m detail to show.
      float groundTone(vec2 uv) {
        float a = texture2D(map, uv).r;
        float b = texture2D(map, uv * 0.6936 + vec2(0.371, 0.713)).r;
        float v = (a + b) * 0.5;
        return v < 0.81 ? 0.76 : v < 0.9 ? 0.86 : v < 0.97 ? 0.94 : 1.0;
      }
      // Unfarmed ground: broad lusher and drier patches, a few hundred metres across, with
      // stippled edges, so open country isn't one flat colour.
      vec3 groundMottle(vec2 w) {
        vec2 p = w + fieldSeed;
        float m = sin(dot(p, vec2(0.0041, 0.0023)) + 1.3) * sin(dot(p, vec2(-0.0019, 0.0047)) + 0.4)
          + 0.5 * sin(dot(p, vec2(0.0097, -0.0071)) + 2.1) + 0.3 * sin(dot(p, vec2(0.019, 0.015)));
        float cut = stippleAt(gl_FragCoord.xy + vec2(2.0, 1.0));
        if ((m - 0.22) * 4.0 > cut) return vec3(0.84, 0.91, 0.82);
        if ((-0.32 - m) * 4.0 > cut) return vec3(1.1, 1.08, 0.93);
        return vec3(1.0);
      }
      vec3 fieldColour(vec2 w) {
        float ca = cos(fieldAngle), sa = sin(fieldAngle);
        vec2 p = w + fieldSeed;
        p = vec2(ca * p.x - sa * p.y, sa * p.x + ca * p.y);
        p += vec2(sin(p.y * 0.0041 + 1.3), cos(p.x * 0.0037 + 0.4)) * 34.0;
        vec2 B = vec2(460.0, 340.0);
        vec2 bp = p / B;
        vec2 bi = floor(bp);
        vec2 u = bp - bi;
        vec4 h = fieldHash(bi);
        bool across = h.x < 0.5;
        vec2 uu = across ? u : u.yx;
        vec2 Bc = across ? B : B.yx;
        float s1 = 0.3 + 0.4 * h.y;
        float side = step(s1, uu.x);
        float lo = side * s1;
        float hi = mix(s1, 1.0, side);
        bool split2 = fract(h.w * 5.0 + side * 0.61) < 0.6;
        float s2 = 0.35 + 0.3 * fract(h.z * 7.0 + side * 0.37);
        float side2 = split2 ? step(s2, uu.y) : 0.0;
        float lo2 = split2 ? side2 * s2 : 0.0;
        float hi2 = split2 ? mix(s2, 1.0, side2) : 1.0;
        float ex = min(uu.x - lo, hi - uu.x) * Bc.x;
        float ey = min(uu.y - lo2, hi2 - uu.y) * Bc.y;
        vec4 f = fieldHash(bi * 3.1 + vec2(side * 1.7, side2 * 2.3));
        vec3 tint = pickTint(floor(f.x * 6.0));
        // Furrows across the short side of about half the fields.
        float wide = (hi - lo) * Bc.x;
        float tall = (hi2 - lo2) * Bc.y;
        float run = wide > tall ? uu.y * Bc.y : uu.x * Bc.x;
        // Furrows and hedgerows are a few metres across, so they fade out with distance rather
        // than shimmer: furrows by 1.4 km, hedgerows by 3 km.
        float far = distance(cameraPosition, vGroundPos);
        if (f.y < 0.5 && far < 1400.0) tint *= fract(run / (7.0 + f.z * 6.0)) < 0.5 ? 0.93 : 1.04;
        if (min(ex, ey) < 3.5 && far < 3000.0) tint = vec3(fieldHedge, fieldHedge * 1.04, fieldHedge * 0.9);
        return tint;
      }`;
    function withGround(sh) {
      Object.assign(sh.uniforms, fieldU);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float farm;\nvarying vec3 vGroundPos;\nvarying float vFarm;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvGroundPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvFarm = farm;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>\n${GROUND_GLSL}`)
        .replace(
          '#include <map_fragment>',
          `diffuseColor.rgb *= groundTone(vUv);
          if (vFarm > 0.01 && vFarm > stippleAt(gl_FragCoord.xy + vec2(1.0, 2.0))) diffuseColor.rgb *= fieldColour(vGroundPos.xz);
          else diffuseColor.rgb *= groundMottle(vGroundPos.xz);`,
        );
    }
    terrainMat.onBeforeCompile = (sh) => {
      withCloudShadow(sh);
      withGround(sh);
    };
    /** Raw grid height at a point (below 0 is under water), on the mesh's own triangles. */
    function heightAt(x, z) {
      if (!heights) return SEA_FLOOR;
      const N = T_SEGS + 1;
      const cell = (T_HALF * 2) / T_SEGS;
      const fx = clamp((x + T_HALF) / cell, 0, T_SEGS - 0.001);
      const fz = clamp((z + T_HALF) / cell, 0, T_SEGS - 0.001);
      const i = Math.floor(fx);
      const j = Math.floor(fz);
      const tx = fx - i;
      const tz = fz - j;
      const h00 = heights[j * N + i];
      const h10 = heights[j * N + i + 1];
      const h01 = heights[(j + 1) * N + i];
      const h11 = heights[(j + 1) * N + i + 1];
      // PlaneGeometry splits each cell along its (i, j+1)-(i+1, j) diagonal.
      return tx + tz <= 1 ? h00 + (h10 - h00) * tx + (h01 - h00) * tz : h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
    }
    /** Ground or sea height under a point (the sea is at 0). */
    const groundAt = (x, z) => Math.max(0, heightAt(x, z));
    const landAt = (x, z) => {
      if (!heights) return SEA_FLOOR;
      const N = T_SEGS + 1;
      const cell = (T_HALF * 2) / T_SEGS;
      const i = clamp(Math.round((x + T_HALF) / cell), 0, T_SEGS);
      const j = clamp(Math.round((z + T_HALF) / cell), 0, T_SEGS);
      return heights[j * N + i];
    };
    /** Whether a point is on open water that joins the sea (see buildTerrain). */
    const openWaterAt = (x, z) => {
      if (!openWater) return false;
      const N = T_SEGS + 1;
      const cell = (T_HALF * 2) / T_SEGS;
      const i = clamp(Math.round((x + T_HALF) / cell), 0, T_SEGS);
      const j = clamp(Math.round((z + T_HALF) / cell), 0, T_SEGS);
      return openWater[j * N + i] === 1;
    };
    /** Share of the operation area under water. */
    function waterShare() {
      let wet = 0;
      let all = 0;
      for (let z = -ARENA; z <= ARENA; z += 250) {
        for (let x = -ARENA; x <= ARENA; x += 250) {
          all += 1;
          if (landAt(x, z) < 0) wet += 1;
        }
      }
      return wet / all;
    }

    // Dynamic under-cloud lighting state: cools ambient/fog only when below a cloud ceiling.
    const weatherLook = {
      ceilingY: 0,
      underCool: 0,
      baseHemi: 0.56,
      baseSun: 0.75,
      baseFog: new THREE.Color(0xbfd8ee),
      coolFog: new THREE.Color(0x52698a),
      curUnder: 0,
    };
    let activeWeather = WEATHER_TYPES.cumulus;
    function applyTheatre(th, storm, biome = BIOMES.temperate, weather = WEATHER_TYPES.cumulus) {
      activeWeather = weather;
      skyUniforms.top.value.set(weather.id === 'underdeck' ? 0x1c2f58 : th.sky[0]);
      skyUniforms.horizon.value.set(weather.id === 'underdeck' ? 0x627ea3 : th.sky[1]);
      const sd = skyUniforms.sunDir.value.set(...th.sunDir).normalize();
      if (weather.sunElev !== undefined) {
        const horiz = Math.hypot(sd.x, sd.z) || 1;
        sd.set((sd.x / horiz) * Math.sqrt(1 - weather.sunElev ** 2), weather.sunElev, (sd.z / horiz) * Math.sqrt(1 - weather.sunElev ** 2)).normalize();
      }
      skyUniforms.sunColor.value.set(weather.id === 'underdeck' ? 0xffc878 : th.sun);
      skyUniforms.weatherFade.value = weather.skyFade;
      skyUniforms.weatherDim.value = weather.skyDim;
      skyUniforms.horizonBand.value = weather.horizonBand || 0;
      skyUniforms.bandColor.value.set(weather.id === 'underdeck' ? 0xffb15c : 0xffd28a);
      skyUniforms.underTint.value = 0;
      cloudU.horizonBand.value = weather.horizonBand || 0;
      cloudU.bandColor.value.set(weather.id === 'underdeck' ? 0xffb15c : 0xffd28a);

      // Match distance fog to the skybox's horizon colour (wash + dim, without directional sun band).
      const fogCol = skyUniforms.horizon.value.clone();
      const lum = fogCol.r * 0.299 + fogCol.g * 0.587 + fogCol.b * 0.114;
      const wash = clamp(weather.skyFade, 0, 0.72);
      fogCol.lerp(new THREE.Color(lum * 0.92, lum * 0.98, lum * 1.12), wash).multiplyScalar(weather.skyDim);
      scene.fog.color.copy(fogCol);

      const dense = storm || weather.id === 'lowfog';
      scene.fog.near = dense ? th.fogNear * 0.55 : th.fogNear;
      scene.fog.far = dense ? th.fogFar * 0.65 : th.fogFar;
      sun.color.set(weather.id === 'underdeck' ? 0xffcf88 : th.sun);
      sun.position.copy(sd).multiplyScalar(1000);
      weatherLook.ceilingY = weather.ceilingY || 0;
      weatherLook.underCool = weather.underCool || 0;
      weatherLook.baseHemi = th.hemi * 0.62 * weather.skyDim;
      weatherLook.baseSun = 0.75 * (1 - weather.skyFade * 0.35);
      weatherLook.baseFog.copy(fogCol);
      weatherLook.coolFog.copy(fogCol).multiply(new THREE.Color(0.76, 0.84, 0.98));
      weatherLook.curUnder = 0;
      hemi.intensity = weatherLook.baseHemi;
      sun.intensity = weatherLook.baseSun;
      flare.gain = dense ? 0 : weather.id === 'underdeck' ? 0.95 : th.flare ?? 1;
      seaMat.color.set(biome.sea || th.sea);
      seaUniforms.shallow.value.set(biome.shallow || th.shallow);
    }


    // ================================================================ models
    // Everything is built from a few primitives. Aircraft point their nose along +Z.
    const geoCache = new Map();
    const G = (key, make) => {
      if (!geoCache.has(key)) geoCache.set(key, keep(make()));
      return geoCache.get(key);
    };
    // Surface textures. Models have no UVs to speak of, so the texture is box-mapped: projected
    // along whichever of the model's own axes the face points along most, in metres, and blown
    // up in square texels: panel lines, rivets, hatches and vents.
    const panelTex = canvasTexture((g, s) => {
      const r = rng(21);
      const img = g.createImageData(s, s);
      const px = (x, y, v) => {
        const o = (((y + s) % s) * s + ((x + s) % s)) * 4;
        img.data[o] = img.data[o + 1] = img.data[o + 2] = v;
        img.data[o + 3] = 255;
      };
      const rect = (x, y, w, h, v) => {
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(x + i, y + j, v);
      };
      const panels = [];
      const split = (x, y, w, h, depth) => {
        const wide = w >= h;
        const size = wide ? w : h;
        if (size < 22 || depth > 3 || (depth > 1 && r() < 0.3)) return panels.push([x, y, w, h]);
        const cut = 9 + Math.floor(r() * (size - 18));
        if (wide) {
          split(x, y, cut, h, depth + 1);
          split(x + cut, y, w - cut, h, depth + 1);
        } else {
          split(x, y, w, cut, depth + 1);
          split(x, y + cut, w, h - cut, depth + 1);
        }
      };
      split(0, 0, s, s, 0);
      for (const [x, y, w, h] of panels) {
        rect(x, y, w, h, 238 + Math.floor(r() * 18));
        for (let i = 0; i < w; i++) px(x + i, y, 150); // panel lines on the top and left edges;
        for (let j = 0; j < h; j++) px(x, y + j, 150); // the next panel draws the others
        if (r() < 0.5) for (let i = 3; i < w - 2; i += 4) px(x + i, y + 2, 200); // rivets
        if (w >= 14 && h >= 12 && r() < 0.35) {
          // An access hatch: an inset outline with fasteners at the corners.
          const hx = x + 3;
          const hy = y + 3;
          const hw = Math.min(w - 6, 6 + Math.floor(r() * 8));
          const hh = Math.min(h - 6, 5 + Math.floor(r() * 6));
          for (let i = 0; i < hw; i++) px(hx + i, hy, 175), px(hx + i, hy + hh - 1, 175);
          for (let j = 0; j < hh; j++) px(hx, hy + j, 175), px(hx + hw - 1, hy + j, 175);
          for (const [cx, cy] of [[1, 1], [hw - 2, 1], [1, hh - 2], [hw - 2, hh - 2]]) px(hx + cx, hy + cy, 130);
        } else if (w >= 12 && h >= 10 && r() < 0.25) {
          // A vent grille.
          for (let j = 3; j < Math.min(h - 2, 11); j += 2) for (let i = 3; i < w - 3; i++) px(x + i, y + j, 120);
        }
      }
      g.putImageData(img, 0, 0);
    }, 64);
    panelTex.magFilter = THREE.NearestFilter;
    // Buildings get their own 64x64 procedural façade tile: concrete spandrels and recessed dark
    // or faintly lit windows, so cities and villages don't inherit aircraft rivets.
    const buildingTex = canvasTexture((g, s) => {
      const r = rng(43);
      const img = g.createImageData(s, s);
      const put = (x, y, v) => {
        const o = (y * s + x) * 4;
        img.data[o] = img.data[o + 1] = img.data[o + 2] = v;
        img.data[o + 3] = 255;
      };
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) put(x, y, 226 + Math.floor(r() * 14));
      }
      for (let row = 0; row < 4; row++) {
        const y0 = row * 16;
        // Concrete floor slab seam.
        for (let x = 0; x < s; x++) put(x, y0, 185);
        for (let col = 0; col < 4; col++) {
          const x0 = col * 16 + 3;
          const lit = r();
          const glass = lit < 0.14 ? 255 : lit < 0.3 ? 215 : 88 + Math.floor(r() * 34);
          for (let j = 4; j < 13; j++) {
            for (let i = 0; i < 10; i++) {
              const edge = i === 0 || i === 9 || j === 4;
              put(x0 + i, y0 + j, edge ? 140 : glass);
            }
          }
        }
      }
      g.putImageData(img, 0, 0);
    }, 64);
    buildingTex.magFilter = THREE.NearestFilter;
    // PSX-style procedural 64x64 surface tiles (nearest-neighbour) for retro-futuristic landmarks.
    const psxTex = (seed, draw, size = 64) => {
      const t = canvasTexture((g, s) => {
        const r = rng(seed);
        const img = g.createImageData(s, s);
        const put = (x, y, v) => {
          const o = (((y + s) % s) * s + ((x + s) % s)) * 4;
          const c = clamp(Math.round(v), 0, 255);
          img.data[o] = img.data[o + 1] = img.data[o + 2] = c;
          img.data[o + 3] = 255;
        };
        draw(put, r, s);
        g.putImageData(img, 0, 0);
      }, size);
      t.magFilter = THREE.NearestFilter;
      return t;
    };
    const concreteTex = psxTex(101, (put, r, s) => {
      for (let y = 0; y < s; y++) {
        const grime = Math.sin((y / s) * Math.PI * 2) * 8;
        for (let x = 0; x < s; x++) {
          let v = 212 + grime + (r() - 0.5) * 24;
          if (y % 16 === 0 || x % 32 === 0) v -= 46;
          else if ((y % 16 === 1 || x % 32 === 1) && r() < 0.7) v += 14;
          // Form-tie rivet dots in panel corners.
          if ((y % 16 === 3 || y % 16 === 13) && (x % 32 === 4 || x % 32 === 28)) v = 115;
          put(x, y, v);
        }
      }
    });
    const plazaTex = psxTex(103, (put, r, s) => {
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const tx = Math.floor(x / 16);
          const ty = Math.floor(y / 16);
          const alt = ((tx + ty) & 1) ? 10 : -8;
          let v = 216 + alt + (r() - 0.5) * 16;
          if (x % 16 === 0 || y % 16 === 0) v = 128;
          else if (x % 16 === 1 || y % 16 === 1) v += 12;
          put(x, y, v);
        }
      }
    });
    const domeTex = psxTex(107, (put, r, s) => {
      for (let y = 0; y < s; y++) {
        const row = Math.floor(y / 16);
        const xOff = (row & 1) ? 8 : 0;
        for (let x = 0; x < s; x++) {
          const xs = (x + xOff) % s;
          const col = Math.floor(xs / 16);
          const shade = (((row * 7 + col * 13) % 5) - 2) * 8;
          let v = 224 + shade + (r() - 0.5) * 14;
          const lx = xs % 16;
          const ly = y % 16;
          if (ly === 0 || lx === 0 || Math.abs(lx - ly) === 0 || Math.abs(lx + ly - 15) === 0) v = 138;
          put(x, y, v);
        }
      }
    });
    const ribbedTex = psxTex(109, (put, r, s) => {
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const rib = x % 4;
          let v = rib === 0 ? 156 : rib === 1 ? 236 : rib === 2 ? 214 : 182;
          v += (r() - 0.5) * 14;
          if (y % 16 === 0) v -= 44;
          else if (y % 16 === 1) v += 12;
          put(x, y, v);
        }
      }
    });
    const runwayTex = psxTex(113, (put, r, s) => {
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const band = Math.abs(x - s * 0.5) < 12 ? -18 : 0;
          let v = 198 + band + (r() - 0.5) * 34;
          if (y % 32 === 0 && r() < 0.75) v -= 32;
          if (x === 0 || x === 63) v -= 24;
          put(x, y, v);
        }
      }
    });
    const solarTex = psxTex(127, (put, r, s) => {
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const sheen = Math.sin(((x + y) / s) * Math.PI * 2) * 14;
          let v = 178 + sheen + (r() - 0.5) * 16;
          if (x % 16 === 0 || y % 16 === 0) v = 248;
          else if (x % 8 === 0) v = 132;
          put(x, y, v);
        }
      }
    });
    const turfTex = psxTex(131, (put, r, s) => {
      for (let y = 0; y < s; y++) {
        const stripe = ((Math.floor(xMod(y, 16) / 8)) ? 12 : -10);
        for (let x = 0; x < s; x++) {
          const dither = ((x + y) & 1) ? 8 : -8;
          const tuft = r() < 0.08 ? -28 : 0;
          put(x, y, 210 + stripe + dither * 0.5 + tuft + (r() - 0.5) * 20);
        }
      }
      function xMod(a, b) { return ((a % b) + b) % b; }
    });
    const poolTex = psxTex(137, (put, r, s) => {
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const wave = Math.sin((x + y * 0.6) * 0.35) * 18;
          let v = 210 + wave + (r() - 0.5) * 12;
          if (x % 16 === 0 || y % 16 === 0) v -= 26;
          put(x, y, v);
        }
      }
    });
    const SURFACES = {
      panel: { tex: { value: panelTex }, metres: 3.2 },
      building: { tex: { value: buildingTex }, metres: 16.0, scaled: true, roof: true },
      concrete: { tex: { value: concreteTex }, metres: 24.0, scaled: true },
      plaza: { tex: { value: plazaTex }, metres: 28.0, scaled: true },
      dome: { tex: { value: domeTex }, metres: 22.0, scaled: true },
      ribbed: { tex: { value: ribbedTex }, metres: 18.0, scaled: true },
      runway: { tex: { value: runwayTex }, metres: 32.0, scaled: true },
      solar: { tex: { value: solarTex }, metres: 10.0, scaled: true },
      turf: { tex: { value: turfTex }, metres: 24.0, scaled: true },
      pool: { tex: { value: poolTex }, metres: 18.0, scaled: true },
    };
    function boxMapped(mat, kind) {
      const surf = SURFACES[kind];
      mat.userData.surface = kind;
      mat.extensions = { ...(mat.extensions || {}), derivatives: true };
      const posExpr = surf.scaled
        ? `#ifdef USE_INSTANCING
          vec3 surfScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        #else
          vec3 surfScale = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
        #endif
        vSurfPos = position * surfScale;`
        : 'vSurfPos = position;';
      const fragBody = surf.roof
        ? `vec3 surfN = abs(normalize(cross(dFdx(vSurfPos), dFdy(vSurfPos))));
          if (surfN.y > 0.7) {
            diffuseColor.rgb *= 0.82;
          } else {
            vec2 surfUv = surfN.x > surfN.z ? vSurfPos.zy : vSurfPos.xy;
            diffuseColor.rgb *= texture2D(surfTex, surfUv / ${surf.metres.toFixed(2)}).rgb;
          }`
        : `vec3 surfN = abs(normalize(cross(dFdx(vSurfPos), dFdy(vSurfPos))));
          vec2 surfUv = surfN.x > surfN.y && surfN.x > surfN.z ? vSurfPos.zy : (surfN.y > surfN.z ? vSurfPos.xz : vSurfPos.xy);
          diffuseColor.rgb *= texture2D(surfTex, surfUv / ${surf.metres.toFixed(2)}).rgb;`;
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.surfTex = surf.tex;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vSurfPos;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>\n${posExpr}`);
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform sampler2D surfTex;\nvarying vec3 vSurfPos;')
          .replace('#include <map_fragment>', `#include <map_fragment>\n${fragBody}`);
      };
      mat.customProgramCacheKey = () => `surf-${kind}`;
      return mat;
    }
    const matCache = new Map();
    /** A model material. `tex` picks the box-mapped surface: 'panel' (the default) or 'none'. */
    const P = (color, { tex = 'panel', ...extra } = {}) => {
      const k = `${color}:${tex}:${JSON.stringify(extra)}`;
      if (!matCache.has(k)) {
        const mat = keep(new THREE.MeshPhongMaterial({ color, shininess: 40, specular: 0x333333, flatShading: true, ...extra }));
        matCache.set(k, tex === 'none' ? mat : boxMapped(mat, tex));
      }
      return matCache.get(k);
    };
    /** An unlit colour: lights and glowing trim strips. */
    const B = (color) => {
      const k = `basic:${color}`;
      if (!matCache.has(k)) matCache.set(k, keep(new THREE.MeshBasicMaterial({ color })));
      return matCache.get(k);
    };
    const glass = P(0x15202e, { tex: 'none', shininess: 90, specular: 0x99aabb });
    const dark = P(0x22262c);

    /** A flat plate from an outline of [x, z] points (nose = +z), `t` thick. */
    function plate(points, t) {
      const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
      const g = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false });
      g.rotateX(-Math.PI / 2);
      g.translate(0, -t / 2, 0);
      return g;
    }
    function cyl(rTop, rBot, len, seg = 8) {
      const g = new THREE.CylinderGeometry(rTop, rBot, len, seg);
      g.rotateX(Math.PI / 2); // top towards +z
      return g;
    }
    // Engine glow: three flat rings (white core, yellow, orange), blown up in square texels.
    const glowTex = canvasTexture((g, s) => {
      for (const [r, fill] of [
        [0.9, 'rgba(255,120,40,0.12)'],
        [0.6, 'rgba(255,190,90,0.7)'],
        [0.32, 'rgba(255,248,225,1)'],
      ]) {
        g.fillStyle = fill;
        g.beginPath();
        g.arc(s / 2, s / 2, (r * s) / 2, 0, Math.PI * 2);
        g.fill();
      }
    }, 32);
    glowTex.wrapS = glowTex.wrapT = THREE.ClampToEdgeWrapping;
    glowTex.magFilter = THREE.NearestFilter;
    const flameMat = keep(new THREE.SpriteMaterial({ map: glowTex, color: 0xffb070, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));

    const goldGlass = P(0x6e5a2c, { tex: 'none', shininess: 90, specular: 0xd8c08a });
    const box = (w, hgt, len) => new THREE.BoxGeometry(w, hgt, len);
    /**
     * A body lofted through cross-sections, listed nose first: each is [z, half width, half
     * height, centre y]. Every section is a `sides`-gon, rounder or squarer by `square` (0-1),
     * turned by `turn` (0 puts corners at the sides: chines). `rake` slides the front section's
     * top forward and its bottom back, by that many metres, for a swept intake lip. The geometry
     * has three groups (sides, front cap, back cap), so an intake can paint its mouth dark.
     */
    function loft(sections, { sides = 8, square = 0.3, turn = 0.5, rake = 0 } = {}) {
      const e = 1 - square * 0.75;
      const rings = sections.map(([z, hw, hh, y = 0], i) => {
        const ring = [];
        for (let k = 0; k < sides; k++) {
          const a = ((k + turn) / sides) * Math.PI * 2;
          const c = Math.cos(a);
          const s = Math.sin(a);
          const sy = Math.sign(s) * Math.abs(s) ** e;
          ring.push([Math.sign(c) * Math.abs(c) ** e * hw, y + sy * hh, z + (i === 0 ? rake * sy : 0)]);
        }
        return ring;
      });
      const v = [];
      const tri = (a, b, c) => v.push(...a, ...b, ...c);
      for (let i = 0; i < rings.length - 1; i++) {
        const A = rings[i];
        const B = rings[i + 1];
        for (let k = 0; k < sides; k++) {
          const k2 = (k + 1) % sides;
          tri(A[k], B[k], B[k2]);
          tri(A[k], B[k2], A[k2]);
        }
      }
      const sideCount = v.length / 3;
      const cap = (ring, back) => {
        const c = [0, 1, 2].map((d) => ring.reduce((sum, p) => sum + p[d], 0) / sides);
        for (let k = 0; k < sides; k++) (back ? tri(c, ring[(k + 1) % sides], ring[k]) : tri(c, ring[k], ring[(k + 1) % sides]));
      };
      cap(rings[0], false);
      cap(rings[rings.length - 1], true);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      g.computeVertexNormals();
      g.addGroup(0, sideCount, 0);
      g.addGroup(sideCount, sides * 3, 1);
      g.addGroup(sideCount + sides * 3, sides * 3, 2);
      return g;
    }
    /** A slim intake duct: a lofted tube whose raked front face is the dark mouth. */
    function intake(z, len, hw, hh, y, { rake = 0.25, sides = 6, square = 0.6, turn = 0.5, taper = 0.8 } = {}) {
      return loft([[z, hw, hh, y], [z - len * 0.4, hw * 1.05, hh * 1.04, y], [z - len, hw * taper, hh * taper, y * 0.7]], { sides, square, turn, rake });
    }
    /** A low-poly canopy: a stretched, faceted half-egg. */
    function bubble(w, hgt, len) {
      const s = new THREE.SphereGeometry(1, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2);
      s.scale(w, hgt, len);
      return s;
    }
    /** A fin in the plane x = 0: points are [height, z]. */
    function finPlate(points, t = 0.22) {
      const f = plate(points, t);
      f.rotateZ(Math.PI / 2);
      return f;
    }
    /** A delta of foreplanes either side of the nose (an outline mirrored across x = 0). */
    function canards(span, root, z, sweep) {
      return plate([[-span, z - sweep - root * 0.3], [-span, z - sweep], [-0.5, z + root * 0.5], [0.5, z + root * 0.5], [span, z - sweep], [span, z - sweep - root * 0.3], [0.5, z - root * 0.5], [-0.5, z - root * 0.5]], 0.16);
    }
    // ---------------------------------------------------------------- decals and detail
    // Markings come from one small atlas drawn on first use, in the HUD's pixel font: tail
    // numbers and the emblem in white (their material tints them), caution stripes and
    // stencils in their own colours. Cells are [x, y, w, h] in atlas pixels.
    const DECAL_CELLS = {
      n0: [0, 0, 24, 16], n1: [24, 0, 24, 16], n2: [48, 0, 24, 16], n3: [72, 0, 24, 16], n4: [96, 0, 24, 16],
      stripes: [0, 16, 64, 8],
      caution: [64, 16, 64, 8],
      combine: [0, 24, 16, 16],
      rescue: [16, 24, 48, 8],
      nostep: [64, 24, 48, 8],
      n5: [0, 40, 24, 16], n6: [24, 40, 24, 16], n7: [48, 40, 24, 16], n8: [72, 40, 24, 16], n9: [96, 40, 24, 16],
      n10: [0, 56, 24, 16], n11: [24, 56, 24, 16],
      korvan: [48, 56, 16, 16],
      lyrae: [64, 56, 16, 16],
    };
    const TAIL_NUMBERS = {
      wren: ['n0', '07'], anvil: ['n1', '21'], gale: ['n2', '13'], shrike: ['n3', '42'], nightjar: ['n4', '00'],
      mallet: ['n5', '11'], mastiff: ['n6', '33'], ram: ['n7', '58'], bulwark: ['n8', '64'], colossus: ['n9', '01'],
      squall: ['n10', '26'], vega: ['n11', '99'],
    };
    let decalTex = null;
    function decalAtlas() {
      if (decalTex) return decalTex;
      decalTex = canvasTexture((g) => {
        const text = (str, x, y, k, color) => {
          g.fillStyle = color;
          [...str].forEach((ch, i) => (GLYPHS[ch] || []).forEach((row, j) => {
            for (let b = 0; b < 5; b++) if (row & (16 >> b)) g.fillRect(x + (i * 6 + b) * k, y + j * k, k, k);
          }));
        };
        for (const [cell, num] of Object.values(TAIL_NUMBERS)) text(num, DECAL_CELLS[cell][0] + 1, 1, 2, '#ffffff');
        // Hazard stripes, yellow and black on the diagonal.
        for (let x = 0; x < 64; x++) for (let y = 16; y < 24; y++) {
          g.fillStyle = Math.floor((x + y) / 4) % 2 ? '#15171b' : '#f2c230';
          g.fillRect(x, y, 1, 1);
        }
        g.fillStyle = '#f2c230';
        g.fillRect(64, 16, 64, 8);
        text('CAUTION', 66, 16.5, 1, '#15171b');
        // Wing marks, in white for their material to tint. The Combine (the enemy): a ring round a
        // downward wedge. Korvan and Lyrae: their own marks (see MARKS).
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.arc(8, 32, 7.5, 0, Math.PI * 2);
        g.arc(8, 32, 5.5, 0, Math.PI * 2, true);
        g.fill();
        g.beginPath();
        g.moveTo(3.5, 28.5);
        g.lineTo(12.5, 28.5);
        g.lineTo(8, 36.5);
        g.closePath();
        g.fill();
        for (const id of ['korvan', 'lyrae']) {
          const [cx, cy] = DECAL_CELLS[id];
          g.save();
          g.translate(cx + 0.5, cy + 0.5);
          g.scale(15 / 100, 15 / 100);
          drawMark(g, id, '#ffffff');
          g.restore();
        }
        text('▶ RESCUE', 17, 24.5, 1, '#f2c230');
        text('NO STEP', 65, 24.5, 1, '#e8ecef');
      }, 128);
      decalTex.magFilter = THREE.NearestFilter;
      decalTex.minFilter = THREE.NearestFilter;
      decalTex.generateMipmaps = false;
      decalTex.wrapS = decalTex.wrapT = THREE.ClampToEdgeWrapping;
      return decalTex;
    }
    /** A decal material: the atlas cut out at its alpha, drawn just in front of the surface. */
    function decalMat(tint) {
      const k = `decal:${tint}`;
      if (!matCache.has(k)) {
        matCache.set(k, keep(new THREE.MeshPhongMaterial({ color: tint, map: decalAtlas(), alphaTest: 0.5, flatShading: true, shininess: 30, specular: 0x222222, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })));
      }
      return matCache.get(k);
    }
    /** A quad showing one atlas cell, facing +z, `w` by `h` metres; `flip` mirrors it. */
    function decalQuad(cell, w, h, flip = false) {
      const [x, y, cw, ch] = DECAL_CELLS[cell];
      const q = new THREE.PlaneGeometry(w, h);
      const uv = q.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        const u = flip ? 1 - uv.getX(i) : uv.getX(i);
        uv.setXY(i, (x + u * cw) / 128, 1 - (y + (1 - uv.getY(i)) * ch) / 128);
      }
      return q;
    }
    /** Luminance 0-1 of a hex colour, to pick dark or light markings over it. */
    const lum = (hex) => (0.3 * ((hex >> 16) & 255) + 0.59 * ((hex >> 8) & 255) + 0.11 * (hex & 255)) / 255;
    /**
     * Hard-surface detail for an airframe, in the mecha style: missiles on pylons, sensors,
     * antenna blades, armour plates in the trim colour, glowing trim lines, wingtip lights and
     * markings. Positions are in the airframe's own metres (nose +z, x across, y up).
     */
    function detailKit(add, body, trim, color, accent, shape, mark = 'combine') {
      const white = P(0xdfe3e8);
      const metal = P(0x4a515b);
      const ink = decalMat(lum(color) > 0.45 ? 0x1b1f26 : 0xe8ecef);
      const plain = decalMat(0xffffff);
      const crest = decalMat(accent);
      const on = (parent, mesh) => {
        if (parent) {
          mesh.removeFromParent();
          parent.add(mesh);
        }
        return mesh;
      };
      /** A side decal at x (both sides when `both`), facing out from the body. */
      const sideDecal = (cell, mat, x, y, z, w, h, parent = null, both = true) => {
        for (const sx of both ? [-1, 1] : [Math.sign(x) || 1]) {
          const m = on(parent, add(G(`dq-${cell}-${w}-${h}-${sx}`, () => decalQuad(cell, w, h, false)), mat, sx * Math.abs(x), y, z));
          m.rotation.y = (sx * Math.PI) / 2;
        }
      };
      return {
        missile(x, y, z, len = 2.9) {
          add(G(`m-body-${len}`, () => cyl(0.14, 0.14, len, 6)), white, x, y, z);
          add(G('m-nose', () => cyl(0, 0.14, 0.55, 6)), metal, x, y, z + len / 2 + 0.27);
          add(G('m-fins', () => {
            const f = plate([[-0.42, -0.5], [-0.42, -0.15], [0.42, -0.15], [0.42, -0.5]], 0.04);
            const v = f.clone().rotateZ(Math.PI / 2);
            const geo = new THREE.BufferGeometry();
            const pa = f.attributes.position.array; // extruded plates are not indexed
            const pb = v.attributes.position.array;
            const all = new Float32Array(pa.length + pb.length);
            all.set(pa);
            all.set(pb, pa.length);
            geo.setAttribute('position', new THREE.BufferAttribute(all, 3));
            geo.computeVertexNormals();
            return geo;
          }), metal, x, y, z - len / 2 + 0.2);
          add(G(`m-pylon-${len}`, () => box(0.1, 0.26, len * 0.55)), metal, x, y + 0.24, z + 0.1);
        },
        pitot(y, z, len) {
          add(G(`pitot-${len}`, () => cyl(0.03, 0.05, len, 4)), metal, 0, y, z + len / 2);
        },
        sensor(y, z, r = 0.2) {
          add(G(`sensor-${r}`, () => new THREE.SphereGeometry(r, 6, 4)), glass, 0, y, z);
        },
        blade(y, z, h = 0.5, x = 0) {
          add(G(`blade-${h}`, () => finPlate([[0, -0.25], [0, 0.25], [h, 0.05], [h, -0.2]], 0.05)), metal, x, y, z);
        },
        hump(w, h, len, y, z) {
          add(G(`hump-${w}-${h}-${len}`, () => loft([[len / 2, w * 0.3, h * 0.4, 0], [len * 0.3, w, h, 0], [-len / 2, w * 0.8, h * 0.7, 0]], { sides: 6, square: 0.6 })), body, 0, y, z);
        },
        armour(x, y, z, w, h, len, mat = trim) {
          for (const sx of x ? [-1, 1] : [1]) add(G(`arm-${w}-${h}-${len}`, () => box(w, h, len)), mat, sx * x, y, z);
        },
        vents(y, z, n = 3) {
          for (let i = 0; i < n; i++) add(G('vent', () => box(0.36, 0.06, 0.12)), dark, 0, y, z - i * 0.26);
        },
        strip(x, y, z, len) {
          for (const sx of [-1, 1]) add(G(`strip-${len}`, () => box(0.05, 0.07, len)), B(accent), sx * x, y, z);
        },
        lights(x, y, z) {
          add(G('light', () => box(0.12, 0.12, 0.3)), B(0xff3b3b), -x, y, z);
          add(G('light', () => box(0.12, 0.12, 0.3)), B(0x39ff88), x, y, z);
        },
        number(x, y, z, w, h, parent = null) {
          const [cell] = TAIL_NUMBERS[shape] || TAIL_NUMBERS.wren;
          for (const sx of [-1, 1]) {
            const m = on(parent, add(G(`dq-${cell}-${w}-${h}`, () => decalQuad(cell, w, h)), ink, sx * x, y, z));
            m.rotation.y = (sx * Math.PI) / 2;
          }
        },
        stripes: (x, y, z, w, h, parent) => sideDecal('stripes', plain, x, y, z, w, h, parent),
        caution: (x, y, z, w, h) => sideDecal('caution', plain, x, y, z, w, h),
        rescue: (x, y, z, w, h) => sideDecal('rescue', plain, x, y, z, w, h),
        /** The owner's mark on top of each wing: the manufacturer's, or the Combine's on enemy jets. */
        emblem(x, y, z, size) {
          for (const sx of [-1, 1]) {
            // Mirrored, so it reads the right way round from above and behind (nose +z puts +x on the left).
            const m = add(G(`dq-${mark}-${size}-f`, () => decalQuad(mark, size, size, true)), crest, sx * x, y, z);
            m.rotation.x = -Math.PI / 2;
          }
        },
        /** A rocket pod: a stubby tube with a dark face of launch tubes, on a pylon. */
        pod(x, y, z, len = 2.4, r = 0.32) {
          add(G(`pod-${len}-${r}`, () => cyl(r, r, len, 6)), [metal, dark, metal], x, y, z);
          add(G(`pod-pylon-${len}`, () => box(0.1, 0.3, len * 0.5)), metal, x, y + r + 0.1, z);
        },
        /** A heavy missile: fat and long, with a band in the trim colour. */
        heavy(x, y, z) {
          add(G('h-body', () => cyl(0.24, 0.24, 3.8, 6)), white, x, y, z);
          add(G('h-nose', () => cyl(0, 0.24, 0.8, 6)), metal, x, y, z + 2.3);
          add(G('h-band', () => cyl(0.26, 0.26, 0.2, 6)), trim, x, y, z + 1.2);
          add(G('h-fins', () => {
            const f = plate([[-0.62, -0.7], [-0.62, -0.2], [0.62, -0.2], [0.62, -0.7]], 0.05);
            const v = f.clone().rotateZ(Math.PI / 2);
            const geo = new THREE.BufferGeometry();
            const pa = f.attributes.position.array;
            const pb = v.attributes.position.array;
            const all = new Float32Array(pa.length + pb.length);
            all.set(pa);
            all.set(pb, pa.length);
            geo.setAttribute('position', new THREE.BufferAttribute(all, 3));
            geo.computeVertexNormals();
            return geo;
          }), metal, x, y, z - 1.6);
          add(G('h-pylon', () => box(0.12, 0.32, 2.0)), metal, x, y + 0.36, z + 0.2);
        },
        /** A three-barrel cannon under the nose. */
        gun(y, z, len) {
          for (const [dx, dy] of [[-0.1, 0], [0.1, 0], [0, 0.16]]) add(G(`gun-${len}`, () => cyl(0.06, 0.06, len, 5)), metal, dx, y + dy, z);
          add(G('gun-mount', () => box(0.46, 0.4, 1.0)), dark, 0, y + 0.06, z - len / 2);
        },
        /** Railgun rails along the belly, a glowing core between them. */
        rail(y, z, len) {
          for (const sx of [-1, 1]) add(G(`rail-${len}`, () => box(0.12, 0.34, len)), metal, sx * 0.26, y, z);
          add(G(`rail-core-${len}`, () => box(0.08, 0.08, len * 0.96)), B(accent), 0, y - 0.04, z);
        },
        /** A grid of missile hatches set into the back. */
        hatches(y, z, cols, rows) {
          for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) add(G('hatch', () => box(0.52, 0.06, 0.52)), dark, (i - (cols - 1) / 2) * 0.7, y, z - j * 0.7);
        },
        /** A flak turret: a squat dome with twin barrels. */
        turret(y, z, below = false) {
          const k = below ? -1 : 1;
          add(G('tur-dome', () => new THREE.SphereGeometry(0.5, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, below ? -0.7 : 0.7, 1)), metal, 0, y, z);
          for (const sx of [-1, 1]) add(G('tur-barrel', () => cyl(0.05, 0.05, 1.4, 4)), dark, sx * 0.14, y + k * 0.22, z + 0.7);
        },
        /** An attack drone carried under the wing until it is launched. */
        dockedDrone(x, y, z) {
          add(G('dd-body', () => loft([[1.6, 0, 0], [1.0, 0.2, 0.14], [-0.8, 0.26, 0.16], [-1.6, 0.14, 0.1]], { sides: 6, square: 0.2 })), white, x, y, z);
          add(G('dd-wing', () => plate([[-1.4, -1.5], [-1.4, -1.2], [-0.2, 0.6], [0.2, 0.6], [1.4, -1.2], [1.4, -1.5]], 0.08)), white, x, y, z);
          add(G('dd-eye', () => box(0.22, 0.06, 0.16)), B(accent), x, y + 0.12, z + 1.0);
          add(G('dd-pylon', () => box(0.1, 0.3, 1.2)), metal, x, y + 0.26, z);
        },
        nostep(x, y, z, w, h) {
          for (const sx of [-1, 1]) {
            const m = add(G(`dq-nostep-${w}-${h}`, () => decalQuad('nostep', w, h)), plain, sx * x, y, z);
            m.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
          }
        },
      };
    }

    /** Where a lofted body's flat side face is at z: x of the face, centre y, half its height. */
    function sideAt(sections, z, { sides = 8, square = 0.3 } = {}) {
      const e = 1 - square * 0.75;
      let i = 0;
      while (i < sections.length - 2 && sections[i + 1][0] > z) i += 1;
      const [z0, w0, h0, y0 = 0] = sections[i];
      const [z1, w1, h1, y1 = 0] = sections[i + 1];
      const t = clamp((z0 - z) / (z0 - z1), 0, 1);
      return {
        x: lerp(w0, w1, t) * Math.cos(Math.PI / sides) ** e + 0.012,
        y: lerp(y0, y1, t),
        h: lerp(h0, h1, t) * Math.sin(Math.PI / sides) ** e,
      };
    }
    // Airframe shapes: original near-future designs, built low-poly and faceted like a late-90s
    // console game's, then dressed in mecha-style hard-surface detail (see detailKit): missiles
    // on pylons, sensors, antenna blades, armour plates, glowing trim lines, wingtip lights and
    // markings. Nose along +z, x across, y up. Intakes are slim raked ducts blended into the
    // body; the Gale and the Shrike fly with canards.
    const BODY = {
      wren: [[9.6, 0, 0, 0.05], [8.3, 0.3, 0.28, 0.05], [6.5, 0.6, 0.52, 0.1], [4.3, 0.8, 0.7, 0.14], [1.2, 0.9, 0.76, 0.1], [-2.6, 0.86, 0.72, 0.04], [-5.3, 0.68, 0.62, 0]],
      anvil: [[11.2, 0, 0, 0.12], [9.7, 0.42, 0.38, 0.12], [7.6, 0.82, 0.66, 0.2], [5.2, 1.02, 0.8, 0.25], [3.2, 1.7, 0.74, 0.08], [-4.2, 1.9, 0.72, 0], [-7.6, 1.55, 0.58, 0]],
      gale: [[13.4, 0, 0, 0.15], [11.6, 0.4, 0.38, 0.15], [9.2, 0.8, 0.7, 0.2], [6.6, 0.98, 0.82, 0.25], [4.2, 1.6, 0.8, 0.06], [-5.2, 1.7, 0.8, 0], [-8.6, 1.5, 0.7, 0]],
      shrike: [[10.9, 0, 0, 0.1], [9.3, 0.4, 0.4, 0.18], [7.1, 0.78, 0.72, 0.32], [4.7, 0.94, 0.84, 0.38], [1.0, 0.9, 0.68, 0.34], [-4.0, 0.74, 0.5, 0.26], [-7.2, 0.42, 0.34, 0.26], [-8.9, 0.1, 0.1, 0.26]],
      nightjar: [[8.8, 0, 0, 0], [7.3, 0.6, 0.3, 0.02], [5.2, 1.05, 0.46, 0.06], [2.4, 1.55, 0.54, 0.06], [-2.2, 1.66, 0.52, 0], [-5.3, 1.38, 0.42, 0], [-6.1, 1.3, 0.36, 0]],
      mallet: [[9.4, 0, 0, 0], [8.0, 0.42, 0.4, 0], [6.0, 0.8, 0.7, 0.08], [3.6, 1.0, 0.86, 0.1], [0.4, 1.05, 0.9, 0.06], [-3.4, 0.98, 0.84, 0.04], [-6.2, 0.78, 0.7, 0.02]],
      mastiff: [[8.6, 0, 0, -0.1], [7.4, 0.55, 0.5, -0.05], [5.6, 1.1, 0.8, 0.05], [2.8, 1.5, 0.95, 0.1], [-2.0, 1.9, 0.9, 0.05], [-6.0, 1.75, 0.8, 0], [-7.4, 1.5, 0.66, 0]],
      ram: [[12.0, 0, 0, 0.1], [10.5, 0.36, 0.36, 0.1], [8.2, 0.7, 0.62, 0.14], [5.4, 0.86, 0.74, 0.16], [2.0, 0.9, 0.72, 0.1], [-6.0, 0.8, 0.66, 0.04], [-8.4, 0.6, 0.5, 0]],
      bulwark: [[10.6, 0, 0, 0], [9.2, 0.6, 0.5, 0.05], [7.0, 1.3, 0.9, 0.12], [3.8, 2.1, 1.1, 0.12], [-2.4, 2.4, 1.1, 0.08], [-6.8, 2.0, 0.92, 0.04], [-8.6, 1.6, 0.76, 0]],
      colossus: [[13.0, 0, 0, 0.1], [11.6, 0.46, 0.44, 0.12], [9.2, 0.96, 0.8, 0.2], [6.2, 1.3, 0.96, 0.24], [3.2, 2.1, 0.9, 0.1], [-4.8, 2.3, 0.86, 0.02], [-9.0, 1.9, 0.72, 0]],
      squall: [[11.0, 0, 0, 0], [9.6, 0.38, 0.34, 0.02], [7.4, 0.72, 0.58, 0.06], [4.4, 0.98, 0.7, 0.08], [0.6, 1.3, 0.66, 0.04], [-4.4, 1.1, 0.56, 0], [-7.0, 0.7, 0.42, 0]],
      vega: [[12.4, 0, 0, 0.05], [10.8, 0.34, 0.32, 0.07], [8.4, 0.66, 0.56, 0.12], [5.2, 0.9, 0.7, 0.14], [1.4, 1.5, 0.64, 0.06], [-4.6, 1.6, 0.58, 0], [-8.0, 1.2, 0.46, 0]],
      drone: [[3.6, 0, 0, 0], [2.6, 0.4, 0.28, 0.02], [0.2, 0.62, 0.36, 0.02], [-2.6, 0.5, 0.3, 0], [-3.6, 0.3, 0.2, 0]],
      bomber: [[11.5, 0, 0, -0.2], [10.2, 0.8, 0.75, -0.1], [8.0, 1.35, 1.3, 0], [3, 1.5, 1.45, 0], [-7, 1.45, 1.4, 0.05], [-11.5, 0.75, 0.85, 0.35], [-13.2, 0.3, 0.4, 0.5]],
    };
    const SHAPES = {
      // A light single-engine fighter: a slim blended body, a shallow chin scoop, cropped delta.
      wren(add, body, trim, D) {
        add(G('w-body', () => loft(BODY.wren)), body);
        add(G('w-canopy', () => bubble(0.46, 0.58, 1.7)), glass, 0, 0.68, 4.6);
        add(G('w-intake', () => intake(3.4, 4.2, 0.46, 0.3, -0.82, { rake: 0.3 })), [body, dark, body]);
        add(G('w-wing', () => plate([[-5.4, -3.9], [-5.4, -3.2], [-1.2, 0.8], [-0.55, 4.6], [0.55, 4.6], [1.2, 0.8], [5.4, -3.2], [5.4, -3.9]], 0.22)), body, 0, -0.12, -0.2);
        add(G('w-stab-l', () => plate([[-3.3, -6.2], [-3.3, -5.6], [-0.66, -3.8], [-0.66, -5.6]], 0.18)), body, 0, -0.08, 0);
        add(G('w-stab-r', () => plate([[0.66, -5.6], [0.66, -3.8], [3.3, -5.6], [3.3, -6.2]], 0.18)), body, 0, -0.08, 0);
        add(G('w-fin', () => finPlate([[0, -6.8], [0, -3.0], [0.01, -3.0], [3.4, -6.1], [3.4, -7.0]])), trim, 0, 0.6, 0);
        add(G('w-tips', () => plate([[-5.5, -3.9], [-5.5, -2.3], [-5.3, -2.3], [-5.3, -3.9]], 0.24)), trim, 0, -0.12, -0.2);
        add(G('w-nozzle', () => loft([[-5.2, 0.62, 0.6], [-6.5, 0.52, 0.5]], { sides: 8 })), dark);
        D.pitot(0.05, 9.5, 1.1);
        D.sensor(0.62, 6.7, 0.18);
        D.hump(0.42, 0.3, 4.4, 0.72, 0.7);
        D.vents(1.0, 0.4);
        D.blade(0.98, -1.4, 0.45);
        D.armour(0.5, -0.82, 1.9, 0.08, 0.34, 2.4);
        const mid = sideAt(BODY.wren, -0.8);
        D.strip(mid.x, mid.y + 0.12, -0.8, 3.4);
        for (const sx of [-1, 1]) {
          D.missile(sx * 2.6, -0.62, -2.0);
          D.missile(sx * 4.1, -0.58, -3.0);
        }
        D.lights(5.52, -0.12, -2.3);
        D.number(0.13, 2.2, -5.7, 1.5, 1.0);
        const cock = sideAt(BODY.wren, 2.4);
        D.stripes(cock.x, cock.y + 0.18, 2.4, 1.2, 0.18);
        const nose = sideAt(BODY.wren, 5.6);
        D.rescue(nose.x, nose.y, 5.6, 0.9, 0.15);
        D.emblem(3.3, 0.0, -2.4, 1.1);
        D.nostep(1.7, 0.0, -1.2, 1.0, 0.17);
        return -6.5;
      },
      // A heavy twin-engine striker: a broad lifting body, slim raked side intakes, two fins, bombs.
      anvil(add, body, trim, D) {
        add(G('a-body', () => loft(BODY.anvil, { square: 0.5 })), body);
        add(G('a-canopy', () => bubble(0.52, 0.6, 2.0)), glass, 0, 0.9, 6.2);
        for (const sx of [-1, 1]) {
          add(G('a-intake', () => intake(4.7, 3.6, 0.4, 0.58, -0.08, { rake: 0.45, taper: 0.9 })), [body, dark, body], sx * 1.45, 0, 0);
          add(G('a-bomb', () => cyl(0.3, 0.3, 3.0, 6)), dark, sx * 3.4, -0.6, -1.0);
          add(G('a-nozzle', () => loft([[-7.5, 0.66, 0.6], [-8.7, 0.58, 0.52]], { sides: 8 })), dark, sx * 0.8, -0.05, 0);
          D.missile(sx * 5.0, -0.46, -3.6);
        }
        add(G('a-wing', () => plate([[-6.8, -4.8], [-6.8, -3.7], [-1.6, 1.6], [1.6, 1.6], [6.8, -3.7], [6.8, -4.8]], 0.26)), body, 0, 0.05, -0.4);
        add(G('a-stab-l', () => plate([[-4.5, -8.9], [-4.5, -8.1], [-1.42, -6.3], [-1.42, -8.5]], 0.2)), body, 0, -0.1, 0);
        add(G('a-stab-r', () => plate([[1.42, -8.5], [1.42, -6.3], [4.5, -8.1], [4.5, -8.9]], 0.2)), body, 0, -0.1, 0);
        for (const sx of [-1, 1]) add(G('a-fin', () => finPlate([[0, -8.2], [0, -4.9], [0.01, -4.9], [3.2, -7.3], [3.2, -8.3]])), trim, sx * 1.35, 0.55, 0);
        D.pitot(0.12, 11.1, 0.9);
        D.sensor(0.62, 8.3, 0.2);
        D.hump(0.6, 0.34, 5.0, 0.7, 1.2);
        D.vents(1.02, 0.6);
        D.blade(1.0, -2.2, 0.5);
        D.blade(1.0, 3.1, 0.35);
        D.armour(1.86, -0.36, 3.6, 0.08, 0.3, 2.4);
        const mid = sideAt(BODY.anvil, -1.5, { square: 0.5 });
        D.strip(mid.x, mid.y + 0.2, -1.5, 4.6);
        D.lights(6.85, 0.05, -4.2);
        D.number(1.48, 2.05, -7.1, 1.4, 0.9);
        D.stripes(1.86, 0.1, 4.0, 1.2, 0.22);
        const nose = sideAt(BODY.anvil, 8.6, { square: 0.5 });
        D.rescue(nose.x, nose.y, 8.6, 0.9, 0.15);
        D.emblem(4.0, 0.19, -2.8, 1.3);
        D.nostep(2.3, 0.19, -0.7, 1.0, 0.17);
        return -8.7;
      },
      // A long, fast interceptor: a slim body, slim raked side intakes, canards, a high wing and
      // twin fins canted out.
      gale(add, body, trim, D) {
        add(G('g-body', () => loft(BODY.gale, { square: 0.5 })), body);
        add(G('g-canopy', () => bubble(0.5, 0.56, 2.1)), glass, 0, 0.94, 7.8);
        add(G('g-canards', () => canards(2.9, 1.6, 6.4, 1.1)), trim, 0, 0.32, 0);
        for (const sx of [-1, 1]) {
          add(G('g-intake', () => intake(5.4, 3.8, 0.42, 0.7, -0.1, { rake: 0.55, taper: 0.9 })), [body, dark, body], sx * 1.5, 0, 0);
          add(G('g-nozzle', () => loft([[-8.4, 0.74, 0.68], [-9.8, 0.66, 0.6]], { sides: 8 })), dark, sx * 0.85, 0, 0);
          const fin = add(G('g-fin', () => finPlate([[0, -8.4], [0, -4.7], [0.01, -4.7], [3.3, -7.8], [3.3, -8.7]])), trim, sx * 1.25, 0.7, 0);
          fin.rotation.z = -sx * 0.2;
          D.number(0.13, 1.6, -7.4, 1.4, 0.9, fin);
          D.missile(sx * 3.0, 0.05, -2.6);
          D.missile(sx * 4.8, 0.05, -3.8);
        }
        add(G('g-wing', () => plate([[-6.6, -4.5], [-6.6, -3.6], [-1.5, 0.7], [1.5, 0.7], [6.6, -3.6], [6.6, -4.5]], 0.24)), body, 0, 0.55, -0.6);
        add(G('g-stab-l', () => plate([[-4.6, -8.8], [-4.6, -8.0], [-1.52, -6.0], [-1.52, -8.3]], 0.2)), body, 0, 0, 0);
        add(G('g-stab-r', () => plate([[1.52, -8.3], [1.52, -6.0], [4.6, -8.0], [4.6, -8.8]], 0.2)), body, 0, 0, 0);
        D.sensor(0.78, 10.0, 0.2);
        D.hump(0.55, 0.32, 5.5, 0.8, 1.0);
        D.vents(1.1, 0.4);
        D.blade(1.08, -2.8, 0.5);
        const mid = sideAt(BODY.gale, -2.5, { square: 0.5 });
        D.strip(mid.x, mid.y + 0.15, -2.5, 4.0);
        D.lights(6.65, 0.55, -4.0);
        D.stripes(1.9, -0.1, 4.4, 1.2, 0.26);
        const nose = sideAt(BODY.gale, 10.4, { square: 0.5 });
        D.rescue(nose.x, nose.y, 10.4, 0.9, 0.15);
        D.emblem(3.9, 0.68, -2.8, 1.2);
        D.nostep(2.1, 0.68, -0.9, 1.0, 0.17);
        return -9.8;
      },
      // An agile twin-engine dogfighter: engines in nacelles set apart, their intake lips slim and
      // raked, canards at the wing roots, fins on the nacelles, a tail sting and wingtip rails.
      shrike(add, body, trim, D) {
        add(G('s-body', () => loft(BODY.shrike)), body);
        add(G('s-canopy', () => bubble(0.5, 0.62, 1.8)), glass, 0, 1.12, 5.7);
        add(G('s-canards', () => canards(2.5, 1.3, 3.6, 0.9)), trim, 0, 0.32, 0);
        for (const sx of [-1, 1]) {
          add(G('s-nacelle', () => loft([[3.6, 0.5, 0.56, -0.5], [2.0, 0.72, 0.68, -0.42], [-4.0, 0.76, 0.7, -0.36], [-7.0, 0.66, 0.62, -0.36]], { square: 0.45, rake: -0.4 })), [body, dark, body], sx * 1.35, 0, 0);
          add(G('s-nozzle', () => loft([[-7.0, 0.62, 0.58], [-8.0, 0.56, 0.52]], { sides: 8 })), dark, sx * 1.35, -0.36, 0);
          add(G('s-fin', () => finPlate([[0, -7.6], [0, -3.8], [0.01, -3.8], [3.6, -6.9], [3.6, -7.8]])), trim, sx * 2.25, 0.25, 0);
          add(G('s-rail', () => cyl(0.16, 0.16, 3.4, 5)), dark, sx * 7.45, 0.05, -3.0);
          D.missile(sx * 7.45, -0.25, -2.6, 2.6);
          D.missile(sx * 4.2, -0.4, -2.0);
          D.missile(sx * 1.35, -1.44, -1.0);
        }
        add(G('s-wing', () => plate([[-7.4, -3.8], [-7.4, -2.9], [-2.1, 1.5], [-0.9, 6.0], [0.9, 6.0], [2.1, 1.5], [7.4, -2.9], [7.4, -3.8], [2.2, -4.5], [-2.2, -4.5]], 0.24)), body, 0, 0.05, -0.2);
        add(G('s-stab-l', () => plate([[-5.0, -8.4], [-5.0, -7.6], [-2.05, -5.5], [-2.05, -7.6]], 0.2)), body, 0, -0.3, 0);
        add(G('s-stab-r', () => plate([[2.05, -7.6], [2.05, -5.5], [5.0, -7.6], [5.0, -8.4]], 0.2)), body, 0, -0.3, 0);
        D.pitot(0.1, 10.8, 0.8);
        D.sensor(0.98, 7.2, 0.2);
        D.hump(0.5, 0.3, 5.0, 0.95, 1.4);
        D.vents(1.22, 0.6);
        D.blade(1.2, -2.4, 0.45);
        D.strip(2.06, -0.3, -1.0, 3.6);
        D.lights(7.45, 0.05, -1.15);
        D.number(2.38, 1.85, -6.4, 1.5, 0.9);
        D.stripes(2.05, -0.42, 1.0, 1.2, 0.24);
        const nose = sideAt(BODY.shrike, 8.4);
        D.rescue(nose.x, nose.y, 8.4, 0.9, 0.15);
        D.emblem(4.6, 0.18, -2.0, 1.2);
        D.nostep(3.0, 0.18, -0.4, 1.0, 0.17);
        return -8.0;
      },
      // A stealth fighter: a chined diamond body, slim caret intakes, a diamond wing, fins canted
      // well out, flat nozzles and a gold canopy. Its weapons ride inside, behind bay doors.
      nightjar(add, body, trim, D) {
        add(G('n-body', () => loft(BODY.nightjar, { sides: 6, turn: 0, square: 0.15 })), body);
        add(G('n-canopy', () => bubble(0.5, 0.48, 1.9)), goldGlass, 0, 0.5, 4.7);
        for (const sx of [-1, 1]) {
          const duct = add(G('n-intake', () => intake(3.3, 3.6, 0.36, 0.46, -0.12, { rake: 0.5, sides: 4, square: 0, turn: 0.5, taper: 0.85 })), [body, dark, body], sx * 1.42, 0, 0);
          duct.rotation.y = sx * 0.08;
          add(G('n-nozzle', () => box(1.1, 0.42, 1.1)), dark, sx * 0.72, 0, -6.4);
          const fin = add(G('n-fin', () => finPlate([[0, -7.2], [0, -3.9], [0.01, -3.9], [2.9, -5.9], [2.9, -7.5]], 0.18)), trim, sx * 1.5, 0.35, 0);
          fin.rotation.z = -sx * 0.47;
          D.number(0.1, 1.3, -6.0, 1.4, 0.8, fin);
        }
        add(G('n-wing', () => plate([[-6.8, -3.5], [-6.6, -2.8], [-1.2, 2.6], [1.2, 2.6], [6.6, -2.8], [6.8, -3.5], [2.0, -5.5], [-2.0, -5.5]], 0.22)), body, 0, -0.05, 0);
        add(G('n-stab-l', () => plate([[-4.4, -7.3], [-4.2, -6.6], [-1.35, -5.0], [-1.35, -7.5]], 0.18)), body, 0, -0.05, 0);
        add(G('n-stab-r', () => plate([[1.35, -7.5], [1.35, -5.0], [4.2, -6.6], [4.4, -7.3]], 0.18)), body, 0, -0.05, 0);
        D.sensor(-0.32, 6.0, 0.16);
        D.armour(0.55, -0.5, -0.6, 0.7, 0.05, 3.2, P(0x2c3038));
        D.vents(0.55, -1.0, 2);
        D.strip(1.64, 0, -2.6, 2.8);
        D.lights(6.75, -0.05, -3.2);
        D.emblem(3.6, 0.07, -2.4, 1.1);
        D.nostep(2.4, 0.07, -1.4, 1.0, 0.17);
        return -6.9;
      },
    };
    // Korvan's airframes: square-sectioned, armoured, hung with ordnance.
    Object.assign(SHAPES, {
      // The workhorse: one engine, a boxy body, a shoulder wing, one big fin and rocket pods.
      mallet(add, body, trim, D) {
        const sq = { square: 0.65 };
        add(G('ml-body', () => loft(BODY.mallet, sq)), body);
        add(G('ml-canopy', () => bubble(0.5, 0.56, 1.8)), glass, 0, 0.88, 5.0);
        add(G('ml-intake', () => intake(4.2, 4.6, 0.62, 0.32, -0.96, { rake: 0.35, square: 0.8 })), [body, dark, body]);
        add(G('ml-wing', () => plate([[-5.6, -3.6], [-5.6, -2.2], [-1.0, 1.8], [1.0, 1.8], [5.6, -2.2], [5.6, -3.6], [1.0, -3.4], [-1.0, -3.4]], 0.28)), body, 0, 0.5, -0.6);
        add(G('ml-stab-l', () => plate([[-3.6, -7.0], [-3.6, -6.0], [-0.78, -4.6], [-0.78, -6.4]], 0.2)), body, 0, 0.1, 0);
        add(G('ml-stab-r', () => plate([[0.78, -6.4], [0.78, -4.6], [3.6, -6.0], [3.6, -7.0]], 0.2)), body, 0, 0.1, 0);
        add(G('ml-fin', () => finPlate([[0, -7.4], [0, -3.4], [0.01, -3.4], [3.6, -6.4], [3.6, -7.6]], 0.26)), trim, 0, 0.8, 0);
        add(G('ml-nozzle', () => loft([[-6.2, 0.7, 0.64], [-7.4, 0.62, 0.56]], { sides: 8, square: 0.4 })), dark);
        for (const sx of [-1, 1]) {
          const strake = add(G('ml-strake', () => finPlate([[0, -6.0], [0, -3.6], [-1.0, -5.0], [-1.0, -6.2]], 0.14)), body, sx * 0.6, -0.72, 0);
          strake.rotation.z = sx * 0.5;
          D.pod(sx * 3.0, 0.02, -1.0);
          D.pod(sx * 4.5, 0.02, -1.6, 2.0, 0.28);
        }
        D.pitot(0.05, 9.3, 1.0);
        D.sensor(0.66, 7.0, 0.18);
        D.hump(0.5, 0.3, 4.2, 0.92, 0.9);
        D.vents(1.04, 0.6, 4);
        D.blade(1.02, -1.6, 0.45);
        D.armour(1.08, -0.2, 2.2, 0.1, 0.5, 2.8);
        const mid = sideAt(BODY.mallet, -2.4, sq);
        D.strip(mid.x, mid.y + 0.3, -2.4, 3.0);
        D.lights(5.66, 0.5, -2.8);
        D.number(0.15, 2.2, -6.4, 1.5, 1.0);
        D.caution(1.07, -0.5, 0.2, 1.2, 0.15);
        const nose = sideAt(BODY.mallet, 6.4, sq);
        D.stripes(nose.x, nose.y + 0.1, 6.4, 1.1, 0.2);
        D.emblem(3.8, 0.65, -1.2, 1.2);
        D.nostep(2.0, 0.65, 0.2, 1.0, 0.17);
        return -7.4;
      },
      // The brawler: short and wide, two engines, a three-barrel cannon in the chin, armour everywhere.
      mastiff(add, body, trim, D) {
        const sq = { square: 0.7 };
        add(G('ms-body', () => loft(BODY.mastiff, sq)), body);
        add(G('ms-canopy', () => bubble(0.56, 0.62, 1.9)), glass, 0, 0.98, 4.2);
        for (const sx of [-1, 1]) {
          add(G('ms-intake', () => intake(3.2, 3.8, 0.42, 0.62, 0, { rake: 0.4, square: 0.8 })), [body, dark, body], sx * 1.62, 0, 0);
          add(G('ms-nozzle', () => loft([[-7.3, 0.62, 0.58], [-8.4, 0.56, 0.52]], { sides: 8, square: 0.4 })), dark, sx * 0.9, 0, 0);
          const fin = add(G('ms-fin', () => finPlate([[0, -7.4], [0, -4.0], [0.01, -4.0], [3.0, -6.4], [3.0, -7.6]], 0.26)), trim, sx * 1.4, 0.75, 0);
          fin.rotation.z = -sx * 0.12;
          D.number(0.14, 1.6, -6.6, 1.3, 0.9, fin);
          D.missile(sx * 3.4, -0.36, -1.8);
          D.missile(sx * 5.0, -0.3, -2.4);
        }
        add(G('ms-wing', () => plate([[-6.4, -3.6], [-6.4, -1.4], [-1.6, 1.8], [1.6, 1.8], [6.4, -1.4], [6.4, -3.6]], 0.3)), body, 0, 0.1, -1.0);
        add(G('ms-stab-l', () => plate([[-4.0, -8.0], [-4.0, -7.0], [-1.52, -5.6], [-1.52, -7.5]], 0.22)), body, 0, 0, 0);
        add(G('ms-stab-r', () => plate([[1.52, -7.5], [1.52, -5.6], [4.0, -7.0], [4.0, -8.0]], 0.22)), body, 0, 0, 0);
        D.gun(-0.62, 8.4, 2.4);
        D.sensor(0.5, 7.0, 0.2);
        D.hump(0.62, 0.36, 4.6, 0.92, 0.4);
        D.vents(1.24, -0.8, 4);
        D.blade(1.26, -2.8, 0.5);
        D.armour(1.96, -0.2, 1.4, 0.1, 0.62, 3.8);
        D.armour(1.2, 0.98, -3.6, 0.7, 0.08, 2.4);
        const mid = sideAt(BODY.mastiff, -3.8, sq);
        D.strip(mid.x, mid.y + 0.32, -3.8, 2.8);
        D.lights(6.45, 0.1, -2.6);
        D.caution(1.98, -0.52, 1.4, 1.2, 0.15);
        const nose = sideAt(BODY.mastiff, 5.4, sq);
        D.stripes(nose.x, nose.y + 0.18, 5.4, 1.2, 0.22);
        D.emblem(4.2, 0.26, -1.8, 1.3);
        D.nostep(2.4, 0.26, -0.4, 1.0, 0.17);
        return -8.4;
      },
      // The interceptor: a slim nose between two huge engines, small high wings, tall fins.
      ram(add, body, trim, D) {
        const sq = { square: 0.5 };
        add(G('rm-body', () => loft(BODY.ram, sq)), body);
        add(G('rm-canopy', () => bubble(0.46, 0.54, 2.0)), glass, 0, 0.74, 7.2);
        for (const sx of [-1, 1]) {
          add(G('rm-nacelle', () => loft([[4.4, 0.62, 0.6, 0], [3.0, 0.86, 0.8, 0], [-6.0, 0.9, 0.84, 0], [-8.8, 0.8, 0.74, 0]], { square: 0.55, rake: 0.5 })), [body, dark, body], sx * 1.7, -0.1, 0);
          add(G('rm-nozzle', () => loft([[-8.8, 0.74, 0.7], [-10.2, 0.66, 0.62]], { sides: 8, square: 0.3 })), dark, sx * 1.7, -0.1, 0);
          const fin = add(G('rm-fin', () => finPlate([[0, -9.2], [0, -5.6], [0.01, -5.6], [3.6, -8.3], [3.6, -9.4]], 0.24)), trim, sx * 1.9, 0.6, 0);
          fin.rotation.z = -sx * 0.08;
          D.number(0.13, 1.8, -8.2, 1.4, 0.9, fin);
          D.heavy(sx * 1.7, -1.32, -2.0);
          D.missile(sx * 4.6, 0.1, -4.6);
        }
        add(G('rm-wing', () => plate([[-6.0, -5.8], [-6.0, -4.9], [-1.8, -0.6], [1.8, -0.6], [6.0, -4.9], [6.0, -5.8]], 0.24)), body, 0, 0.35, 0);
        add(G('rm-stab-l', () => plate([[-4.4, -9.8], [-4.4, -9.0], [-2.52, -7.6], [-2.52, -9.2]], 0.2)), body, 0, -0.1, 0);
        add(G('rm-stab-r', () => plate([[2.52, -9.2], [2.52, -7.6], [4.4, -9.0], [4.4, -9.8]], 0.2)), body, 0, -0.1, 0);
        D.pitot(0.1, 11.9, 1.0);
        D.sensor(0.6, 9.0, 0.18);
        D.hump(0.5, 0.3, 6.0, 0.7, 0.4);
        D.vents(0.98, -1.4);
        D.blade(0.94, -3.4, 0.5);
        D.strip(1.7, 0.72, -2.2, 4.0);
        D.lights(6.05, 0.35, -5.3);
        const nose = sideAt(BODY.ram, 8.6, sq);
        D.stripes(nose.x, nose.y - 0.08, 8.6, 1.2, 0.2);
        D.caution(2.62, -0.1, 1.4, 1.2, 0.15);
        D.emblem(4.1, 0.48, -4.4, 1.1);
        D.nostep(2.5, 0.48, -2.4, 1.0, 0.17);
        return -10.2;
      },
      // The arsenal: a broad slab of a lifting body with missile hatches in its back, a flak turret
      // under its belly and six missiles under each wing.
      bulwark(add, body, trim, D) {
        const sq = { square: 0.8 };
        add(G('bw-body', () => loft(BODY.bulwark, sq)), body);
        add(G('bw-canopy', () => bubble(0.58, 0.6, 2.2)), glass, 0, 0.98, 7.0);
        for (const sx of [-1, 1]) {
          add(G('bw-intake', () => intake(4.6, 4.0, 0.36, 0.66, -0.1, { rake: 0.5, square: 0.9 })), [body, dark, body], sx * 2.2, 0, 0);
          add(G('bw-nozzle', () => box(1.3, 0.7, 1.2)), dark, sx * 0.9, 0, -9.0);
          for (let i = 0; i < 3; i++) D.missile(sx * (3.6 + i * 1.3), -0.52, -2.4 - i * 0.5);
        }
        add(G('bw-wing', () => plate([[-7.6, -4.6], [-7.6, -3.4], [-2.2, 1.0], [2.2, 1.0], [7.6, -3.4], [7.6, -4.6]], 0.3)), body, 0, -0.1, -1.4);
        add(G('bw-stab-l', () => plate([[-4.6, -9.4], [-4.6, -8.4], [-1.62, -6.8], [-1.62, -8.8]], 0.22)), body, 0, 0, 0);
        add(G('bw-stab-r', () => plate([[1.62, -8.8], [1.62, -6.8], [4.6, -8.4], [4.6, -9.4]], 0.22)), body, 0, 0, 0);
        add(G('bw-fin', () => finPlate([[0, -9.6], [0, -4.6], [0.01, -4.6], [4.2, -8.4], [4.2, -9.8]], 0.3)), trim, 0, 1.1, 0);
        D.hatches(1.24, 2.2, 2, 4);
        D.turret(-1.02, 0.6, true);
        D.sensor(0.5, 9.0, 0.2);
        D.blade(1.24, -4.4, 0.5);
        D.vents(1.24, -2.0, 3);
        D.armour(2.4, 0.1, 1.6, 0.1, 0.7, 4.2);
        D.lights(7.65, -0.1, -4.0);
        D.number(0.16, 2.5, -8.6, 1.6, 1.0);
        D.caution(2.46, -0.4, 1.6, 1.4, 0.18);
        const nose = sideAt(BODY.bulwark, 7.6, sq);
        D.stripes(nose.x, nose.y + 0.2, 7.6, 1.4, 0.24);
        D.emblem(5.0, 0.06, -3.4, 1.4);
        D.nostep(2.8, 0.06, -1.6, 1.0, 0.17);
        return -9.6;
      },
      // The flagship: a big twin-engine cranked delta with canards and canted fins, armoured and
      // loaded with heavy missiles.
      colossus(add, body, trim, D) {
        const sq = { square: 0.55 };
        add(G('cl-body', () => loft(BODY.colossus, sq)), body);
        add(G('cl-canopy', () => bubble(0.54, 0.6, 2.3)), glass, 0, 1.02, 7.8);
        add(G('cl-canards', () => canards(3.2, 1.8, 6.4, 1.2)), trim, 0, 0.4, 0);
        for (const sx of [-1, 1]) {
          add(G('cl-intake', () => intake(5.2, 4.2, 0.46, 0.74, -0.1, { rake: 0.55, square: 0.75 })), [body, dark, body], sx * 1.8, 0, 0);
          add(G('cl-nozzle', () => loft([[-9.0, 0.8, 0.74], [-10.4, 0.72, 0.66]], { sides: 8, square: 0.3 })), dark, sx * 1.0, 0, 0);
          const fin = add(G('cl-fin', () => finPlate([[0, -9.4], [0, -5.0], [0.01, -5.0], [3.8, -8.4], [3.8, -9.6]], 0.26)), trim, sx * 1.6, 0.75, 0);
          fin.rotation.z = -sx * 0.32;
          D.number(0.14, 1.9, -8.4, 1.4, 0.9, fin);
          D.heavy(sx * 2.6, -0.9, -1.8);
          D.missile(sx * 4.6, -0.3, -3.4);
          D.missile(sx * 6.2, -0.28, -4.4);
        }
        add(G('cl-wing', () => plate([[-7.8, -5.6], [-7.8, -4.6], [-3.0, -1.2], [-1.6, 3.4], [1.6, 3.4], [3.0, -1.2], [7.8, -4.6], [7.8, -5.6], [2.4, -6.2], [-2.4, -6.2]], 0.28)), body, 0, 0.3, -1.0);
        D.pitot(0.12, 12.9, 0.7);
        D.sensor(0.72, 10.2, 0.22);
        D.sensor(-0.86, 8.6, 0.2);
        D.hump(0.66, 0.38, 6.4, 0.98, 0.8);
        D.vents(1.32, -1.6, 4);
        D.blade(1.32, -3.8, 0.55);
        D.blade(1.3, 2.6, 0.4);
        D.armour(2.3, -0.2, 1.4, 0.1, 0.5, 3.6);
        const mid = sideAt(BODY.colossus, -2.6, sq);
        D.strip(mid.x, mid.y + 0.4, -2.6, 4.6);
        D.lights(7.85, 0.3, -6.0);
        D.caution(2.34, -0.5, 1.4, 1.3, 0.16);
        const nose = sideAt(BODY.colossus, 8.6, sq);
        D.stripes(nose.x, nose.y, 8.6, 1.3, 0.24);
        D.emblem(4.8, 0.46, -4.2, 1.5);
        D.nostep(2.6, 0.46, -2.4, 1.0, 0.17);
        return -10.4;
      },
    });
    // Lyrae's airframes: round-sectioned, smooth and swept.
    Object.assign(SHAPES, {
      // The striker: a smooth body on forward-swept wings, a V tail, and railgun rails along the belly.
      squall(add, body, trim, D) {
        const rd = { square: 0.1, sides: 10 };
        add(G('sq-body', () => loft(BODY.squall, rd)), body);
        add(G('sq-canopy', () => bubble(0.48, 0.56, 2.2)), glass, 0, 0.66, 5.6);
        for (const sx of [-1, 1]) {
          add(G('sq-intake', () => intake(3.0, 4.0, 0.34, 0.44, 0.3, { rake: 0.5, sides: 8, square: 0.2 })), [body, dark, body], sx * 1.2, 0, 0);
          add(G('sq-nozzle', () => loft([[-6.8, 0.5, 0.46], [-7.9, 0.44, 0.4]], { sides: 10, square: 0.1 })), dark, sx * 0.55, 0, 0);
          const v = add(G('sq-vtail', () => finPlate([[0, -7.4], [0, -4.6], [0.01, -4.6], [2.6, -6.8], [2.6, -7.6]], 0.18)), trim, sx * 0.9, 0.4, 0);
          v.rotation.z = -sx * 0.7;
          D.number(0.11, 1.4, -6.6, 1.2, 0.8, v);
          D.missile(sx * 4.6, -0.22, -0.6, 2.6);
        }
        add(G('sq-wing', () => plate([[-6.4, 0.6], [-6.4, -0.4], [-1.4, -3.6], [1.4, -3.6], [6.4, -0.4], [6.4, 0.6], [1.4, -1.2], [-1.4, -1.2]], 0.22)), body, 0, 0, -0.4);
        D.rail(-0.78, 4.2, 12.4);
        D.sensor(0.4, 8.2, 0.16);
        D.hump(0.44, 0.26, 4.2, 0.62, 0.8);
        D.vents(0.86, 0.2, 2);
        D.blade(0.82, -2.0, 0.4);
        const mid = sideAt(BODY.squall, -2.0, rd);
        D.strip(mid.x, mid.y + 0.1, -2.0, 3.0);
        D.lights(6.45, 0, 0.1);
        const nose = sideAt(BODY.squall, 6.6, rd);
        D.stripes(nose.x, nose.y + 0.1, 6.6, 1.0, 0.18);
        D.emblem(3.8, 0.12, -1.6, 1.0);
        D.nostep(2.2, 0.12, -2.4, 0.9, 0.15);
        return -7.9;
      },
      // The flagship: long and sleek, a cranked arrow wing, canards, canted fins, a gold canopy and
      // two attack drones docked under its wings.
      vega(add, body, trim, D) {
        const rd = { square: 0.15, sides: 10 };
        add(G('vg-body', () => loft(BODY.vega, rd)), body);
        add(G('vg-canopy', () => bubble(0.48, 0.52, 2.3)), goldGlass, 0, 0.66, 7.0);
        add(G('vg-canards', () => canards(2.4, 1.2, 7.2, 1.0)), trim, 0, 0.2, 0);
        for (const sx of [-1, 1]) {
          add(G('vg-intake', () => intake(4.6, 4.2, 0.36, 0.5, -0.12, { rake: 0.6, sides: 6, square: 0.1, turn: 0.5, taper: 0.85 })), [body, dark, body], sx * 1.36, 0, 0);
          add(G('vg-nozzle', () => loft([[-8.0, 0.62, 0.5], [-9.2, 0.56, 0.44]], { sides: 10, square: 0.1 })), dark, sx * 0.8, 0, 0);
          const fin = add(G('vg-fin', () => finPlate([[0, -8.6], [0, -5.0], [0.01, -5.0], [3.0, -7.6], [3.0, -8.8]], 0.2)), trim, sx * 1.3, 0.5, 0);
          fin.rotation.z = -sx * 0.4;
          D.number(0.12, 1.6, -7.6, 1.3, 0.8, fin);
          D.dockedDrone(sx * 4.0, -0.55, -2.6);
          D.missile(sx * 6.6, -0.18, -4.6, 2.6);
        }
        add(G('vg-wing', () => plate([[-7.6, -6.0], [-7.6, -5.2], [-2.8, -1.4], [-1.4, 3.6], [1.4, 3.6], [2.8, -1.4], [7.6, -5.2], [7.6, -6.0], [2.4, -6.6], [-2.4, -6.6]], 0.2)), body, 0, 0.02, 0);
        D.sensor(-0.5, 7.8, 0.16);
        D.hump(0.5, 0.26, 5.0, 0.68, 0);
        D.vents(0.94, -1.0, 2);
        D.blade(0.9, -3.0, 0.4);
        const mid = sideAt(BODY.vega, -3.0, rd);
        D.strip(mid.x, mid.y + 0.12, -3.0, 4.2);
        D.lights(7.65, 0.02, -5.6);
        const nose = sideAt(BODY.vega, 8.0, rd);
        D.stripes(nose.x, nose.y + 0.08, 8.0, 1.1, 0.18);
        D.emblem(4.6, 0.13, -4.6, 1.2);
        D.nostep(2.2, 0.13, -1.0, 0.9, 0.15);
        return -9.2;
      },
      // An attack drone: a small flying wing with a glowing eye (drawn at full size, scaled down).
      drone(add, body, trim, D) {
        add(G('dr-body', () => loft(BODY.drone, { square: 0.2, sides: 8 })), body);
        add(G('dr-wing', () => plate([[-4.6, -3.0], [-4.6, -2.4], [-0.6, 2.0], [0.6, 2.0], [4.6, -2.4], [4.6, -3.0], [1.0, -3.4], [-1.0, -3.4]], 0.16)), body);
        for (const sx of [-1, 1]) {
          const fin = add(G('dr-fin', () => finPlate([[0, -3.4], [0, -2.0], [1.1, -3.0], [1.1, -3.6]], 0.12)), trim, sx * 1.0, 0.2, 0);
          fin.rotation.z = -sx * 0.35;
        }
        add(G('dr-eye', () => box(0.6, 0.14, 0.4)), B(0x8ffcf0), 0, 0.3, 2.2);
        D.sensor(-0.3, 2.4, 0.2);
        D.lights(4.62, 0, -2.7);
        return -3.6;
      },
    });
    /**
     * Builds a model once per shape and colours, then merges its parts into one mesh per
     * material, so all the detail costs a handful of draw calls. Returns a fresh group each call.
     */
    const baked = new Map();
    function bakedModel(key, build) {
      if (!baked.has(key)) {
        const src = new THREE.Group();
        const add = (geo, mat, x = 0, y = 0, z = 0) => {
          const m = new THREE.Mesh(geo, mat);
          m.position.set(x, y, z);
          src.add(m);
          return m;
        };
        const info = build(add);
        src.updateMatrixWorld(true);
        const buckets = new Map();
        src.traverse((m) => {
          if (!m.isMesh) return;
          const geo = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrixWorld);
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          const groups = geo.groups.length ? geo.groups : [{ start: 0, count: geo.attributes.position.count, materialIndex: 0 }];
          for (const gr of groups) {
            const mat = mats[gr.materialIndex] || mats[0];
            if (!buckets.has(mat)) buckets.set(mat, []);
            buckets.get(mat).push([geo, gr.start, gr.count]);
          }
        });
        let i = 0;
        const parts = [...buckets].map(([mat, list]) => {
          const n = list.reduce((sum, [, , c]) => sum + c, 0);
          const withUv = list.every(([g]) => g.attributes.uv);
          const pos = new Float32Array(n * 3);
          const nor = new Float32Array(n * 3);
          const uv = withUv ? new Float32Array(n * 2) : null;
          let o = 0;
          for (const [g, start, count] of list) {
            pos.set(g.attributes.position.array.subarray(start * 3, (start + count) * 3), o * 3);
            if (g.attributes.normal) nor.set(g.attributes.normal.array.subarray(start * 3, (start + count) * 3), o * 3);
            if (uv) uv.set(g.attributes.uv.array.subarray(start * 2, (start + count) * 2), o * 2);
            o += count;
          }
          const geo = G(`bake:${key}:${i++}`, () => {
            const out = new THREE.BufferGeometry();
            out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
            out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
            if (uv) out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
            return out;
          });
          return [geo, mat];
        });
        baked.set(key, { parts, info });
      }
      const { parts, info } = baked.get(key);
      const g = new THREE.Group();
      for (const [geo, mat] of parts) g.add(new THREE.Mesh(geo, mat));
      return { g, info };
    }
    /** A fighter in an airframe's shape (see SHAPES), painted in its colours. */
    /** `mark` is the owner's wing mark: a manufacturer for jets of theirs, 'combine' for the enemy. */
    function fighterMesh(color, accent, shape = 'wren', mark = (AIRFRAMES[shape] && AIRFRAMES[shape].faction) || 'combine') {
      const kind = SHAPES[shape] ? shape : 'wren';
      const { g } = bakedModel(`${kind}:${color}:${accent}:${mark}`, (add) => SHAPES[kind](add, P(color), P(accent), detailKit(add, P(color), P(accent), color, accent, kind, mark)));
      return g;
    }

    function bomberMesh(color, accent) {
      return bakedModel(`bomber:${color}:${accent}`, (add) => {
        const body = P(color);
        const trim = P(accent);
        const D = detailKit(add, body, trim, color, accent, 'bomber');
        add(G('bfus', () => loft(BODY.bomber, { sides: 8, square: 0.2 })), body);
        add(G('bcockpit', () => bubble(0.9, 0.45, 1.4)), glass, 0, 0.85, 8.4);
        add(G('bwing', () => plate([[-14, -2.4], [-14, -0.9], [-1, 2.5], [1, 2.5], [14, -0.9], [14, -2.4]], 0.34)), body, 0, 0.3, 0);
        add(G('bstab', () => plate([[-5, -12.5], [-5, -11.5], [0, -9.6], [5, -11.5], [5, -12.5]], 0.26)), body, 0, 0.4, 0);
        add(G('bfin', () => finPlate([[0, -13], [0, -8.5], [4.5, -12.2], [4.5, -13.4]], 0.26)), trim, 0, 1, 0);
        for (const x of [-8, -4.2, 4.2, 8]) {
          add(G('beng', () => intake(2.2, 3.4, 0.5, 0.5, -0.55, { sides: 8, square: 0.1, rake: 0 })), [dark, P(0x14181d), dark], x, 0, 0.4);
          add(G('bpylon', () => box(0.16, 0.5, 2.0)), P(0x4a515b), x, -0.05, 0.6);
        }
        D.sensor(-1.0, 9.0, 0.3);
        D.hump(0.7, 0.4, 6.0, 1.35, 1.0);
        D.blade(1.72, 3.6, 0.6);
        D.blade(1.72, -4.0, 0.6);
        D.vents(1.75, -0.6, 4);
        const mid = sideAt(BODY.bomber, -3.0, { square: 0.2 });
        D.strip(mid.x, mid.y + 0.35, -3.0, 6.0);
        D.lights(14.05, 0.3, -1.6);
        D.number(0.14, 3.0, -11.6, 2.4, 1.4);
        const nose = sideAt(BODY.bomber, 6.0, { square: 0.2 });
        D.stripes(nose.x, nose.y - 0.3, 6.0, 1.8, 0.3);
        D.emblem(8.5, 0.48, -0.6, 2.0);
        return null;
      }).g;
    }

    function groundMesh(type) {
      const g = new THREE.Group();
      const add = (geo, mat, x = 0, y = 0, z = 0) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z);
        g.add(m);
        return m;
      };
      const concrete = P(0x8a8c88);
      const olive = P(0x59613f);
      const red = P(0xb23a3a);
      const hazard = decalMat(0xffffff);
      const navR = B(0xff3b3b);
      const navG = B(0x39ff88);
      if (type === 'sam') {
        add(G('pad', () => new THREE.CylinderGeometry(14, 15, 2, 8)), concrete, 0, 1, 0);
        add(G('samring', () => new THREE.RingGeometry(11.5, 13.4, 8).rotateX(-Math.PI / 2)), P(0xc9a028), 0, 2.08, 0);
        add(G('samcab', () => new THREE.BoxGeometry(4.5, 2.6, 4)), olive, -6.5, 3.3, -4);
        add(G('samcab-w', () => new THREE.BoxGeometry(3.6, 0.8, 0.2)), glass, -6.5, 3.9, -2);
        const rack = add(G('rack', () => new THREE.BoxGeometry(5, 4, 12)), olive, 0, 5, 0);
        rack.rotation.x = -0.6;
        g.userData.spin = rack;
        for (const x of [-1.4, 1.4]) {
          const tube = new THREE.Mesh(G('tube', () => cyl(0.7, 0.7, 10)), red);
          tube.position.set(x, 2.5, 1);
          rack.add(tube);
          const cap = new THREE.Mesh(G('tubecap', () => cyl(0.75, 0.75, 0.6)), dark);
          cap.position.set(x, 2.5, 6);
          rack.add(cap);
        }
        add(G('sam-st', () => decalQuad('stripes', 4.6, 0.7)), hazard, -6.5, 2.45, -1.92);
        add(G('sam-ant', () => cyl(0.12, 0.16, 4.5, 4).rotateX(Math.PI / 2)), dark, 6, 4.2, -5);
        add(G('sam-bcn', () => box(0.6, 0.6, 0.6)), navR, 6, 6.7, -5);
      } else if (type === 'aa') {
        add(G('aabase', () => new THREE.CylinderGeometry(6, 8, 4, 8)), olive, 0, 2, 0);
        add(G('aaring', () => new THREE.CylinderGeometry(9.5, 10.5, 1.8, 8, 1, true)), concrete, 0, 0.9, 0);
        add(G('aaplate', () => new THREE.CylinderGeometry(6.8, 6.8, 0.4, 8)), dark, 0, 4.1, 0);
        const turret = add(G('aatur', () => new THREE.BoxGeometry(5.4, 3.5, 5.2)), olive, 0, 5.7, 0);
        const radome = new THREE.Mesh(G('aarad', () => new THREE.SphereGeometry(1.1, 6, 4)), P(0xdfe3e6));
        radome.position.set(0, 2.2, -1.0);
        turret.add(radome);
        for (const x of [-1.1, 1.1]) {
          const b = new THREE.Mesh(G('aabar', () => cyl(0.3, 0.3, 8, 6)), dark);
          b.position.set(x, 0.8, 4);
          b.rotation.x = -0.7;
          turret.add(b);
          const muzzle = new THREE.Mesh(G('aamuz', () => cyl(0.45, 0.4, 0.7, 6)), red);
          muzzle.position.set(x, 3.3, 6.9);
          muzzle.rotation.x = -0.7;
          turret.add(muzzle);
        }
        g.userData.spin = turret;
      } else if (type === 'radar') {
        add(G('rbase', () => new THREE.BoxGeometry(10, 6, 10)), concrete, 0, 3, 0);
        add(G('rdoor', () => new THREE.BoxGeometry(2.6, 3.2, 0.2)), dark, 0, 1.6, 5.05);
        add(G('rwalk', () => new THREE.BoxGeometry(12.2, 0.4, 12.2)), dark, 0, 6.1, 0);
        add(G('rmast', () => new THREE.CylinderGeometry(0.8, 1.2, 10, 6)), dark, 0, 11, 0);
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
          const strut = add(G('rstrut', () => box(0.35, 11.2, 0.35)), dark, Math.cos(a) * 3.2, 11, Math.sin(a) * 3.2);
          strut.rotation.z = Math.cos(a) * 0.32;
          strut.rotation.x = -Math.sin(a) * 0.32;
        }
        const dish = add(G('rdish', () => new THREE.BoxGeometry(16, 5.4, 1.2)), P(0xdfe3e6), 0, 16.2, 0);
        const bar = new THREE.Mesh(G('rbar', () => new THREE.BoxGeometry(16.6, 0.8, 1.6)), red);
        bar.position.set(0, -2.5, 0);
        dish.add(bar);
        const horn = new THREE.Mesh(G('rhorn', () => new THREE.BoxGeometry(1.4, 1.4, 3.4)), dark);
        horn.position.set(0, 0, 2.0);
        dish.add(horn);
        const bcn = new THREE.Mesh(G('rbcn', () => new THREE.BoxGeometry(0.7, 0.7, 0.7)), navR);
        bcn.position.set(0, 3.2, 0);
        dish.add(bcn);
        g.userData.spin = dish;
      } else if (type === 'depot') {
        const tankPos = [[-9, -6], [8, -7], [0, 9]];
        for (const [x, z] of tankPos) {
          add(G('tank', () => new THREE.CylinderGeometry(6, 6, 8, 12)), P(0xc9b27a), x, 4, z);
          add(G('tank-band', () => new THREE.CylinderGeometry(6.12, 6.12, 1.1, 12)), red, x, 5.4, z);
          add(G('tank-cap', () => new THREE.CylinderGeometry(5.6, 6.0, 0.9, 12)), concrete, x, 8.3, z);
        }
        // Overhead manifold pipes linking tanks toward the pump shed.
        for (const [x, z, len, rot] of [
          [-0.5, -6.5, Math.hypot(17, -1), -Math.atan2(-1, 17)],
          [-4.5, 1.5, Math.hypot(9, 15), -Math.atan2(15, 9)],
          [4, 1, Math.hypot(-8, 16), -Math.atan2(16, -8)],
        ]) {
          const pipe = add(G('dpipe', () => new THREE.BoxGeometry(len, 0.7, 0.7)), dark, x, 5.2, z);
          pipe.rotation.y = rot;
        }
        add(G('shed', () => new THREE.BoxGeometry(12, 5, 8)), concrete, -6, 2.5, 12);
        add(G('shed-roof', () => new THREE.BoxGeometry(12.6, 0.5, 8.6)), dark, -6, 5.1, 12);
        add(G('shed-door', () => new THREE.BoxGeometry(4, 3.2, 0.2)), dark, -6, 1.6, 16.05);
        add(G('shed-light', () => new THREE.BoxGeometry(0.8, 0.5, 0.3)), B(0xffd166), -6, 3.8, 16.12);
      } else if (type === 'corvette' || type === 'freighter') {
        const big = type === 'freighter';
        const hull = P(big ? 0x6b4a3a : 0x6c757d);
        const len = big ? 80 : 70;
        const wid = big ? 16 : 11;
        add(G(`hull${big}`, () => new THREE.BoxGeometry(wid, 7, len)), hull, 0, 1.5, 0);
        add(G(`wl${big}`, () => new THREE.BoxGeometry(wid + 0.3, 1.8, len + 0.2)), red, 0, -0.3, 0);
        add(G(`bow${big}`, () => {
          const c = new THREE.ConeGeometry(wid / 2, big ? 14 : 16, 4);
          c.rotateX(Math.PI / 2);
          c.rotateZ(Math.PI / 4);
          c.scale(1, 0.6, 1);
          return c;
        }), hull, 0, 1.5, big ? 47 : 43);
        if (big) {
          for (const z of [-22, -4, 14]) {
            add(G('cargo', () => new THREE.BoxGeometry(13, 6, 14)), P(z > 0 ? 0x2a7ab0 : z < -10 ? 0xd0662a : 0x7a8a3a), 0, 8, z);
            add(G('cargo-rib', () => new THREE.BoxGeometry(13.4, 0.6, 14.4)), dark, 0, 5.4, z);
          }
          add(G('fbridge', () => new THREE.BoxGeometry(12, 10, 8)), P(0xe9ecef), 0, 9, -33);
          add(G('fwin', () => new THREE.BoxGeometry(12.2, 1.8, 4.2)), glass, 0, 11.4, -31);
          add(G('ffunnel', () => new THREE.CylinderGeometry(1.8, 2.2, 6, 8)), P(0xd0662a), 0, 15.5, -35.5);
          add(G('ffcap', () => new THREE.CylinderGeometry(1.9, 1.9, 1.2, 8)), dark, 0, 18.6, -35.5);
          for (const z of [5, -13]) {
            add(G('fcrane', () => new THREE.BoxGeometry(1.2, 7.5, 1.2)), P(0xe0a82e), 0, 8.8, z);
            add(G('fboom', () => new THREE.BoxGeometry(0.8, 0.8, 12)), P(0xe0a82e), 0, 12.6, z + 4.5);
          }
          add(G('fnav-l', () => box(0.6, 0.6, 0.8)), navR, -6.4, 12.6, -31);
          add(G('fnav-r', () => box(0.6, 0.6, 0.8)), navG, 6.4, 12.6, -31);
        } else {
          add(G('cdeck', () => new THREE.BoxGeometry(9.6, 0.4, 62)), dark, 0, 5.05, 0);
          add(G('cbridge', () => new THREE.BoxGeometry(8, 9, 14)), P(0x9aa1a8), 0, 9, -4);
          add(G('cwin', () => new THREE.BoxGeometry(8.2, 1.6, 5.2)), glass, 0, 11.4, 0.6);
          add(G('cmast', () => new THREE.CylinderGeometry(0.6, 0.8, 12, 6)), dark, 0, 19, -4);
          add(G('cyard', () => new THREE.BoxGeometry(7, 0.45, 0.45)), dark, 0, 21.5, -4);
          add(G('crad', () => new THREE.BoxGeometry(4.2, 0.9, 0.6)), P(0xe9ecef), 0, 25, -4);
          add(G('cheli', () => new THREE.RingGeometry(2.6, 3.3, 12).rotateX(-Math.PI / 2)), P(0xe9ecef), 0, 5.32, -25);
          add(G('cnav-l', () => box(0.5, 0.5, 0.7)), navR, -4.4, 12.2, -1);
          add(G('cnav-r', () => box(0.5, 0.5, 0.7)), navG, 4.4, 12.2, -1);
          const tur = add(G('ctur', () => new THREE.BoxGeometry(5, 3, 6)), P(0x9aa1a8), 0, 6.5, 22);
          const gun = new THREE.Mesh(G('cgun', () => cyl(0.32, 0.36, 9, 6)), dark);
          gun.position.set(0, 0.2, 6.2);
          tur.add(gun);
          g.userData.spin = tur;
        }
      }
      return g;
    }

    /** The Leviathan: a flying wing about 170 m across. Parts are positioned in its frame. */
    function leviathanMesh() {
      const g = new THREE.Group();
      const body = P(0x3d434c);
      const trim = P(0x8f2d2d);
      const wing = new THREE.Mesh(G('lwing', () => plate([[-85, -22], [-85, -14], [-10, 38], [10, 38], [85, -14], [85, -22], [30, -30], [0, -18], [-30, -30]], 6)), body);
      g.add(wing);
      const hump = new THREE.Mesh(G('lhump', () => {
        const s = new THREE.SphereGeometry(1, 16, 10);
        s.scale(14, 6, 34);
        return s;
      }), body);
      hump.position.set(0, 3, 6);
      g.add(hump);
      const canopy = new THREE.Mesh(G('lcanopy', () => bubble(6.5, 3.0, 9.5)), glass);
      canopy.position.set(0, 6.4, 21);
      g.add(canopy);
      const stripe = new THREE.Mesh(G('lstripe', () => plate([[-60, -14], [-60, -10], [-8, 26], [8, 26], [60, -10], [60, -14], [8, 18], [-8, 18]], 0.5)), trim);
      stripe.position.y = 3.2;
      g.add(stripe);
      // Dorsal fins, armour bays, glowing rear trim strips and wingtip nav lights.
      for (const sx of [-1, 1]) {
        const fin = new THREE.Mesh(G('lfin', () => finPlate([[0, -24], [0, -4], [14, -22], [14, -28]], 1.4)), trim);
        fin.position.set(sx * 48, 3, 0);
        fin.rotation.z = -sx * 0.35;
        g.add(fin);
        const bay = new THREE.Mesh(G('lbay', () => new THREE.BoxGeometry(16, 0.8, 12)), dark);
        bay.position.set(sx * 24, 3.2, -10);
        g.add(bay);
        const glow = new THREE.Mesh(G('lglow', () => new THREE.BoxGeometry(24, 0.8, 0.8)), B(0xff5436));
        glow.position.set(sx * 42, 0.5, -24);
        glow.rotation.y = sx * 0.24;
        g.add(glow);
        const nav = new THREE.Mesh(G('lnav', () => new THREE.BoxGeometry(2.2, 1.4, 3.4)), B(sx < 0 ? 0xff3b3b : 0x39ff88));
        nav.position.set(sx * 85.4, 0, -18);
        g.add(nav);
      }
      const spine = new THREE.Mesh(G('lspine', () => new THREE.BoxGeometry(4, 1.6, 36)), dark);
      spine.position.set(0, 8.8, -1);
      g.add(spine);
      return g;
    }
    function engineMesh() {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(G('lengine', () => cyl(4.5, 5.5, 26, 10)), P(0x2b3038)));
      const glow = new THREE.Sprite(flameMat);
      glow.position.z = -15;
      glow.scale.set(14, 14, 1);
      g.add(glow);
      return g;
    }
    function bastionMesh() {
      const g = new THREE.Group();
      const hull = P(0x5f666e);
      const deck = P(0x7d838a);
      const red = P(0xb23a3a);
      const add = (geo, mat, x = 0, y = 0, z = 0) => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z);
        g.add(m);
        return m;
      };
      add(G('bshull', () => new THREE.BoxGeometry(34, 14, 200)), hull, 0, 2, 0);
      add(G('bswl', () => new THREE.BoxGeometry(34.8, 3.6, 200.8)), red, 0, -1.2, 0);
      add(G('bsbow', () => {
        const c = new THREE.ConeGeometry(17, 40, 4);
        c.rotateX(Math.PI / 2);
        c.rotateZ(Math.PI / 4);
        c.scale(1, 0.5, 1);
        return c;
      }), hull, 0, 2, 120);
      add(G('bsdeck', () => new THREE.BoxGeometry(30, 2, 190)), deck, 0, 9.5, 0);
      add(G('bsstrip', () => new THREE.BoxGeometry(2.2, 0.4, 165)), dark, 0, 10.6, 8);
      add(G('bsheli', () => new THREE.RingGeometry(7.5, 9.2, 16).rotateX(-Math.PI / 2)), P(0xe9ecef), 0, 10.7, -76);
      add(G('bstower', () => new THREE.BoxGeometry(18, 22, 26)), deck, 0, 21, -20);
      add(G('bsbridge', () => new THREE.BoxGeometry(22, 5.2, 10)), hull, 0, 28, -14);
      add(G('bswin', () => new THREE.BoxGeometry(22.4, 2.2, 5.2)), glass, 0, 28.4, -10.8);
      add(G('bsmast', () => new THREE.CylinderGeometry(1, 1.5, 30, 6)), dark, 0, 46, -20);
      add(G('bsyard', () => new THREE.BoxGeometry(18, 0.9, 0.9)), dark, 0, 50, -20);
      add(G('bsrad', () => new THREE.BoxGeometry(10, 2.2, 1.0)), P(0xe9ecef), 0, 60.5, -20);
      for (const sx of [-1, 1]) {
        add(G('bsnav', () => new THREE.BoxGeometry(1.1, 1.1, 1.4)), B(sx < 0 ? 0xff3b3b : 0x39ff88), sx * 11.4, 29, -12);
        add(G('bsfunnel', () => new THREE.BoxGeometry(4.4, 9, 10)), dark, sx * 6.5, 16, -42);
        add(G('bsflank', () => new THREE.BoxGeometry(3.2, 4, 28)), hull, sx * 16.5, 8.5, 18);
      }
      return g;
    }
    function launcherMesh() {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(G('blbox', () => new THREE.BoxGeometry(10, 6, 12)), P(0x4b5258)));
      const tubes = new THREE.Mesh(G('bltubes', () => new THREE.BoxGeometry(8, 4, 10)), P(0xb23a3a));
      tubes.position.y = 5;
      tubes.rotation.x = -0.5;
      g.add(tubes);
      return g;
    }
    function turretMesh() {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(G('ltur', () => new THREE.CylinderGeometry(3.5, 4.5, 3, 8)), P(0x2b3038)));
      for (const x of [-1, 1]) {
        const b = new THREE.Mesh(G('aabar', () => cyl(0.3, 0.3, 8, 6)), dark);
        b.position.set(x, 1.5, 3);
        b.rotation.x = -0.6;
        g.add(b);
      }
      return g;
    }
    // ================================================================ retro-futuristic architecture
    // Biome-specific architectural styles: concrete, trim, glazing, glowing accents and preferred
    // power generation methods, applied across cities, airports, campuses, power plants and villages.
    const ARCH_STYLES = {
      temperate: {
        name: 'Modernist Concrete',
        walls: [0xdad6ce, 0xc2c8ce, 0xa8a49c, 0xe8e4dc],
        frame: 0x3e444b,
        deck: 0xc6c5be,
        runway: 0x52565b,
        glass: 0x2d4d63,
        accent: 0xd95830,
        accent2: 0x4c7c99,
        glow: 0xff8844,
        lawn: 0x4f7842,
        pool: 0x357a99,
        powerKinds: ['thermal', 'wind', 'fusion'],
        roofStyle: 'flat',
      },
      tropical: {
        name: 'Coastal Modernism',
        walls: [0xf0ede6, 0xe2e8e4, 0xcfdcd6, 0xe6d6bc],
        frame: 0x355c61,
        deck: 0xd0d4cc,
        runway: 0x5c6265,
        glass: 0x1f6e78,
        accent: 0x28a6a4,
        accent2: 0xe08238,
        glow: 0x58e2d8,
        lawn: 0x3e8f48,
        pool: 0x2ab8c4,
        powerKinds: ['fusion', 'solar', 'thermal'],
        roofStyle: 'canopy',
      },
      arctic: {
        name: 'Polar Station',
        walls: [0xe4eaef, 0xb8c4ce, 0x8c9aa8, 0x6f7e8c],
        frame: 0x2f3b47,
        deck: 0xc2cbd2,
        runway: 0x4f5b66,
        glass: 0x2c5c75,
        accent: 0xe86c20,
        accent2: 0x4ea8c8,
        glow: 0x6fd2f2,
        lawn: 0x8fa4a2,
        pool: 0x2c6f8a,
        powerKinds: ['wind', 'fusion', 'thermal'],
        roofStyle: 'dome',
      },
      autumn: {
        name: 'Bronze Terraced',
        walls: [0xd8ccb4, 0xbfa98e, 0x8c7f70, 0xa88262],
        frame: 0x4a3d34,
        deck: 0xc4bcb0,
        runway: 0x59524c,
        glass: 0x3e4c56,
        accent: 0xc86428,
        accent2: 0x9c4d2e,
        glow: 0xffb454,
        lawn: 0x7c7438,
        pool: 0x3f6470,
        powerKinds: ['thermal', 'wind', 'solar'],
        roofStyle: 'stepped',
      },
      mediterranean: {
        name: 'Whitewash & Azure',
        walls: [0xf4efe4, 0xe8dcc4, 0xd6c6a8, 0xc9bba0],
        frame: 0x7a5c44,
        deck: 0xd8d2c4,
        runway: 0x6e6a62,
        glass: 0x24628c,
        accent: 0xc66b46,
        accent2: 0x2b86b8,
        glow: 0x52c2ee,
        lawn: 0x678042,
        pool: 0x2898c0,
        powerKinds: ['solar', 'wind', 'thermal'],
        roofStyle: 'vault',
      },
      desert: {
        name: 'Alabaster Solar',
        walls: [0xe8d8b8, 0xd6bf94, 0xc0a074, 0xebe0c8],
        frame: 0x6e543a,
        deck: 0xd2c4a8,
        runway: 0x665c50,
        glass: 0x2a6b7a,
        accent: 0xd86e2c,
        accent2: 0x2e8e9c,
        glow: 0xffcc66,
        lawn: 0x748048,
        pool: 0x3098a8,
        powerKinds: ['solar', 'thermal', 'wind'],
        roofStyle: 'flat',
      },
    };
    const archStyleOf = (spec) => ARCH_STYLES[(spec && spec.biome) || 'temperate'] || ARCH_STYLES.temperate;
    // Slowly rotating scenery sub-meshes (wind turbine rotors, radar dishes) cleared on rebuild.
    let detailSpinners = [];
    // World-space cylindrical colliders for generated structures (buildings, spires, domes, towers).
    let archColliders = [];
    const addArchCol = (x, z, r, yMin, yMax, label = 'a building') => {
      if (r > 0 && yMax > yMin) archColliders.push({ x, z, r, yMin, yMax, label });
    };
    const hitArchCollider = (x, y, z, rad = 6) => {
      for (let i = 0; i < archColliders.length; i++) {
        const c = archColliders[i];
        if (y + rad < c.yMin || y - rad > c.yMax) continue;
        const dx = x - c.x;
        const dz = z - c.z;
        const rr = c.r + rad;
        if (dx * dx + dz * dz < rr * rr) return c;
      }
      return null;
    };

    // Shared cached geometries for retro-futuristic architecture.
    const archBoxGeo = () =>
      G('bld', () => {
        const b = new THREE.BoxGeometry(1, 1, 1);
        b.translate(0, 0.5, 0);
        return b;
      });
    const archCylGeo = (seg = 12) =>
      G(`arch-cyl-${seg}`, () => {
        const g = new THREE.CylinderGeometry(1, 1, 1, seg);
        g.translate(0, 0.5, 0);
        return g;
      });
    const archTaperGeo = (rTop = 0.55, seg = 10) =>
      G(`arch-tap-${rTop}-${seg}`, () => {
        const g = new THREE.CylinderGeometry(rTop, 1, 1, seg);
        g.translate(0, 0.5, 0);
        return g;
      });
    const archDomeGeo = (seg = 16) =>
      G(`arch-dome-${seg}`, () => new THREE.SphereGeometry(1, seg, Math.max(6, Math.round(seg * 0.5)), 0, Math.PI * 2, 0, Math.PI * 0.5));
    const archSphereGeo = (seg = 16) => G(`arch-sph-${seg}`, () => new THREE.SphereGeometry(1, seg, Math.max(8, Math.round(seg * 0.6))));
    const archSpireGeo = () =>
      G('arch-spire', () => {
        const pts = [
          new THREE.Vector2(1.0, 0.0),
          new THREE.Vector2(0.76, 0.14),
          new THREE.Vector2(0.50, 0.34),
          new THREE.Vector2(0.32, 0.56),
          new THREE.Vector2(0.22, 0.78),
          new THREE.Vector2(0.28, 1.0),
          new THREE.Vector2(0.18, 1.0),
        ];
        return new THREE.LatheGeometry(pts, 14);
      });
    const archCoolerGeo = () =>
      G('arch-cooler', () => {
        const pts = [
          new THREE.Vector2(1.0, 0.0),
          new THREE.Vector2(0.84, 0.28),
          new THREE.Vector2(0.68, 0.56),
          new THREE.Vector2(0.62, 0.78),
          new THREE.Vector2(0.74, 1.0),
        ];
        return new THREE.LatheGeometry(pts, 14);
      });
    const archSaucerGeo = () =>
      G('arch-saucer', () => {
        const pts = [
          new THREE.Vector2(0.0, -0.22),
          new THREE.Vector2(0.45, -0.18),
          new THREE.Vector2(0.92, -0.06),
          new THREE.Vector2(1.0, 0.02),
          new THREE.Vector2(0.86, 0.12),
          new THREE.Vector2(0.42, 0.2),
          new THREE.Vector2(0.0, 0.22),
        ];
        return new THREE.LatheGeometry(pts, 16);
      });
    const archDishGeo = () =>
      G('arch-dish', () => {
        const pts = [
          new THREE.Vector2(0.02, 0.0),
          new THREE.Vector2(0.35, 0.06),
          new THREE.Vector2(0.70, 0.22),
          new THREE.Vector2(1.0, 0.45),
        ];
        return new THREE.LatheGeometry(pts, 12);
      });
    const archHexRingGeo = () =>
      G('arch-hex-ring', () => {
        const shape = new THREE.Shape();
        const o = 1.0;
        const inner = 0.78;
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          if (i === 0) shape.moveTo(Math.cos(a) * o, Math.sin(a) * o);
          else shape.lineTo(Math.cos(a) * o, Math.sin(a) * o);
        }
        shape.closePath();
        const hole = new THREE.Path();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          if (i === 0) hole.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
          else hole.lineTo(Math.cos(a) * inner, Math.sin(a) * inner);
        }
        hole.closePath();
        shape.holes.push(hole);
        const g = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
        g.rotateX(-Math.PI / 2);
        return g;
      });
    const archCrescentGeo = (inner = 0.62, outer = 1.0, span = Math.PI * 0.72) =>
      G(`arch-cresc-${inner}-${outer}-${span.toFixed(2)}`, () => {
        const shape = new THREE.Shape();
        const segs = 12;
        for (let i = 0; i <= segs; i++) {
          const a = -span / 2 + (i / segs) * span;
          if (i === 0) shape.moveTo(Math.cos(a) * outer, Math.sin(a) * outer);
          else shape.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
        }
        for (let i = segs; i >= 0; i--) {
          const a = -span / 2 + (i / segs) * span;
          shape.lineTo(Math.cos(a) * inner, Math.sin(a) * inner);
        }
        shape.closePath();
        const g = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
        g.rotateX(-Math.PI / 2);
        return g;
      });
    const archVaultGeo = () =>
      G('arch-vault', () => {
        const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 10, 1, false, 0, Math.PI);
        g.rotateZ(Math.PI / 2);
        g.rotateY(Math.PI / 2);
        return g;
      });
    const archBladeGeo = () =>
      G('arch-blade', () => {
        const g = new THREE.BoxGeometry(0.08, 1, 0.03);
        g.translate(0, 0.5, 0);
        return g;
      });
    // Sweeping concave sail/fin monolith inspired by Evangelion Tokyo-3 collector towers & curved airport towers.
    const archSailGeo = () =>
      G('arch-sail', () => {
        const shape = new THREE.Shape();
        shape.moveTo(-0.55, 0.0);
        shape.lineTo(0.85, 0.0);
        shape.bezierCurveTo(0.32, 0.06, 0.14, 0.22, 0.14, 0.48);
        shape.lineTo(0.14, 1.0);
        shape.lineTo(-0.18, 0.94);
        shape.bezierCurveTo(-0.22, 0.55, -0.34, 0.18, -0.55, 0.0);
        shape.closePath();
        const g = new THREE.ExtrudeGeometry(shape, { depth: 0.36, bevelEnabled: false, curveSegments: 14 });
        g.translate(0, 0, -0.18);
        return g;
      });
    // Sweeping gull-wing curved airport terminal canopy.
    const archWingGeo = () =>
      G('arch-wing', () => {
        const shape = new THREE.Shape();
        shape.moveTo(-1.0, 0.0);
        shape.quadraticCurveTo(-0.45, 0.52, 0.0, 0.28);
        shape.quadraticCurveTo(0.45, 0.52, 1.0, 0.0);
        shape.quadraticCurveTo(0.45, 0.24, 0.0, 0.12);
        shape.quadraticCurveTo(-0.45, 0.24, -1.0, 0.0);
        shape.closePath();
        const g = new THREE.ExtrudeGeometry(shape, { depth: 1.0, bevelEnabled: false, curveSegments: 12 });
        g.translate(0, 0, -0.5);
        return g;
      });

    /** Sweeping curved collector monolith tower seated in a glowing circular basin (Images 2, 3, 4). */
    function addCollectorMonolith(parent, x, y, z, scale, rotY, style) {
      const grp = new THREE.Group();
      grp.position.set(x, y, z);
      grp.rotation.y = rotY;
      const rad = 24 * scale;
      const hgt = 112 * scale;
      // Outer circular concrete basin berm collar.
      const rim = new THREE.Mesh(archCylGeo(16), P(style.walls[1], { tex: 'concrete' }));
      rim.scale.set(rad * 1.18, 5.5 * scale, rad * 1.18);
      rim.position.set(0, 0, 0);
      grp.add(rim);
      // Glowing recessed circular collector floor.
      const floor = new THREE.Mesh(archCylGeo(14), B(style.glow));
      floor.scale.set(rad * 0.92, 1.4 * scale, rad * 0.92);
      floor.position.set(0, 4.4 * scale, 0);
      grp.add(floor);
      // Ring of bright radiant emitter nodes inside the basin (Image 3).
      const nodeMat = B(0xffffff);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const node = new THREE.Mesh(archCylGeo(6), nodeMat);
        node.scale.set(2.4 * scale, 1.8 * scale, 2.4 * scale);
        node.position.set(Math.cos(a) * rad * 0.56, 5.2 * scale, Math.sin(a) * rad * 0.56);
        grp.add(node);
      }
      // Tall sweeping concave sail tower flaring out of one rim edge.
      const sail = new THREE.Mesh(archSailGeo(), P(style.walls[0], { tex: 'ribbed' }));
      sail.scale.set(36 * scale, hgt, 56 * scale);
      sail.position.set(-rad * 0.42, 0.2, 0);
      grp.add(sail);
      // Luminous radiant vertical panel strip on the inner face of the sail tower (Images 2 & 3).
      const panel = new THREE.Mesh(archBoxGeo(), B(0xfff6fa));
      panel.scale.set(1.8 * scale, hgt * 0.68, 22 * scale);
      panel.position.set(-rad * 0.42 + 6.2 * scale, hgt * 0.26, 0);
      grp.add(panel);
      // Dark contrasting structural side accent strip & lightning needle.
      const accent = new THREE.Mesh(archBoxGeo(), P(style.accent, { tex: 'concrete' }));
      accent.scale.set(3.2 * scale, hgt * 0.95, 2.4 * scale);
      accent.position.set(-rad * 0.42 - 6.8 * scale, 0.2, 10.6 * scale);
      grp.add(accent);
      const needle = new THREE.Mesh(archCylGeo(6), P(style.frame, { tex: 'concrete' }));
      needle.scale.set(0.9 * scale, 18 * scale, 0.9 * scale);
      needle.position.set(-rad * 0.42 - 1.5 * scale, hgt * 0.97, 0);
      grp.add(needle);
      parent.add(grp);
    }

    /** Sample min & max terrain height across a circular footprint so pads never clip or float. */
    function padElevation(x, z, radius) {
      let mn = groundAt(x, z);
      let mx = mn;
      const rings = [radius * 0.5, radius * 0.92, radius * 1.06];
      for (const rad of rings) {
        const steps = rad < radius * 0.6 ? 6 : 12;
        for (let i = 0; i < steps; i++) {
          const a = (i / steps) * Math.PI * 2;
          const y = groundAt(x + Math.cos(a) * rad, z + Math.sin(a) * rad);
          if (y < mn) mn = y;
          if (y > mx) mx = y;
        }
      }
      const baseY = mx + 2.0;
      return { baseY, skirtH: Math.max(24, baseY - mn + 26) };
    }

    /** Sample min & max ground height across a rectangular runway + pad corridor. */
    function rectElevation(x, z, heading, halfW, halfL) {
      const dx = Math.sin(heading);
      const dz = Math.cos(heading);
      const rx = dz;
      const rz = -dx;
      let mn = groundAt(x, z);
      let mx = mn;
      for (let u = -halfW; u <= halfW; u += halfW * 0.5) {
        for (let v = -halfL; v <= halfL; v += halfL * 0.25) {
          const y = groundAt(x + rx * u + dx * v, z + rz * u + dz * v);
          if (y < mn) mn = y;
          if (y > mx) mx = y;
        }
      }
      const baseY = mx + 2.2;
      return { baseY, skirtH: Math.max(26, baseY - mn + 28) };
    }

    /** Build a rotating parabolic radar dish perched on a concrete pedestal. */
    function addRadarDish(parent, x, y, z, scale, style, spinList) {
      const ped = new THREE.Mesh(archTaperGeo(0.55, 8), P(style.frame, { tex: 'concrete' }));
      ped.scale.set(6 * scale, 18 * scale, 6 * scale);
      ped.position.set(x, y, z);
      parent.add(ped);

      const pivot = new THREE.Group();
      pivot.position.set(x, y + 18 * scale, z);
      const dish = new THREE.Mesh(archDishGeo(), P(style.walls[0], { tex: 'dome', side: THREE.DoubleSide }));
      dish.scale.set(13 * scale, 13 * scale, 13 * scale);
      dish.rotation.x = 0.72;
      pivot.add(dish);
      const tip = new THREE.Mesh(archSphereGeo(6), B(style.glow));
      tip.scale.setScalar(1.3 * scale);
      tip.position.set(0, 8 * scale, 6 * scale);
      pivot.add(tip);
      parent.add(pivot);
      if (spinList) spinList.push({ obj: pivot, axis: 'y', speed: 0.35 });
    }

    /** Build a flared hyperboloid retro-futuristic spire tower (inspired by Brasília / Niemeyer). */
    function addHyperSpire(parent, x, y, z, rad, height, style) {
      const spire = new THREE.Mesh(archSpireGeo(), P(style.walls[0], { tex: 'ribbed', side: THREE.DoubleSide }));
      spire.scale.set(rad, height, rad);
      spire.position.set(x, y, z);
      parent.add(spire);
      // Radial vertical buttress fins wrapping the curve.
      const finMat = P(style.frame, { tex: 'concrete' });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const fin = new THREE.Mesh(archBoxGeo(), finMat);
        fin.scale.set(rad * 0.08, height * 0.78, rad * 0.55);
        fin.position.set(x + Math.sin(a) * rad * 0.42, y, z + Math.cos(a) * rad * 0.42);
        fin.rotation.y = a;
        parent.add(fin);
      }
      const ring = new THREE.Mesh(archCylGeo(12), B(style.glow));
      ring.scale.set(rad * 0.30, Math.max(2.2, height * 0.04), rad * 0.30);
      ring.position.set(x, y + height * 0.96, z);
      parent.add(ring);
      const needle = new THREE.Mesh(archCylGeo(6), P(style.accent, { tex: 'concrete' }));
      needle.scale.set(rad * 0.04, height * 0.28, rad * 0.04);
      needle.position.set(x, y + height, z);
      parent.add(needle);
    }

    /** Build a saucer / mushroom observation tower. */
    function addSaucerTower(parent, x, y, z, rad, height, style) {
      const stem = new THREE.Mesh(archTaperGeo(0.55, 10), P(style.walls[1], { tex: 'ribbed' }));
      stem.scale.set(rad * 0.32, height, rad * 0.32);
      stem.position.set(x, y, z);
      parent.add(stem);
      const disc = new THREE.Mesh(archSaucerGeo(), P(style.walls[0], { tex: 'dome' }));
      disc.scale.set(rad, rad * 0.55, rad);
      disc.position.set(x, y + height * 0.92, z);
      parent.add(disc);
      const band = new THREE.Mesh(archCylGeo(14), P(style.glass, { tex: 'building', shininess: 90, specular: 0x99bbcc }));
      band.scale.set(rad * 0.92, rad * 0.09, rad * 0.92);
      band.position.set(x, y + height * 0.89, z);
      parent.add(band);
      const beacon = new THREE.Mesh(archCylGeo(8), B(style.glow));
      beacon.scale.set(rad * 0.14, height * 0.22, rad * 0.14);
      beacon.position.set(x, y + height, z);
      parent.add(beacon);
    }

    /** Build a spherical / geodesic dome pavilion on a raised collar. */
    function addExpoDome(parent, x, y, z, rad, style, fullSphere = false) {
      const plinth = new THREE.Mesh(archCylGeo(12), P(style.deck, { tex: 'concrete' }));
      plinth.scale.set(rad * 1.18, rad * 0.25, rad * 1.18);
      plinth.position.set(x, y, z);
      parent.add(plinth);
      if (fullSphere) {
        const sph = new THREE.Mesh(archSphereGeo(16), P(style.walls[0], { tex: 'dome', shininess: 55 }));
        sph.scale.setScalar(rad);
        sph.position.set(x, y + rad * 0.95, z);
        parent.add(sph);
      } else {
        const dome = new THREE.Mesh(archDomeGeo(14), P(style.walls[0], { tex: 'dome', shininess: 50 }));
        dome.scale.set(rad, rad * 0.82, rad);
        dome.position.set(x, y + rad * 0.24, z);
        parent.add(dome);
      }
      const collar = new THREE.Mesh(archCylGeo(14), B(style.glow));
      collar.scale.set(rad * 1.03, Math.max(1.8, rad * 0.08), rad * 1.03);
      collar.position.set(x, y + rad * 0.25, z);
      parent.add(collar);
    }

    /** Drape any polyline (straight avenue or curving suburban loop) as a dark road ribbon. */
    function addPolyRoad(pts, halfW, pos, idx, roadPts) {
      if (pts.length < 2) return;
      const samples = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az] = pts[i];
        const [bx, bz] = pts[i + 1];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 22));
        for (let s = 0; s < n; s++) samples.push([lerp(ax, bx, s / n), lerp(az, bz, s / n)]);
      }
      samples.push(pts[pts.length - 1]);
      const base = pos.length / 3;
      samples.forEach(([x, z], i) => {
        const [px, pz] = samples[Math.max(0, i - 1)];
        const [nx, nz] = samples[Math.min(samples.length - 1, i + 1)];
        const len = Math.hypot(nx - px, nz - pz) || 1;
        const sx = (-(nz - pz) / len) * halfW;
        const sz = ((nx - px) / len) * halfW;
        pos.push(x + sx, groundAt(x + sx, z + sz) + 2.6, z + sz, x - sx, groundAt(x - sx, z - sz) + 2.6, z - sz);
        if (roadPts && i % 2 === 0) roadPts.push([x, z]);
        if (i > 0) {
          const a = base + (i - 1) * 2;
          idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
      });
    }

    /** Add a local straight street ribbon draped over groundAt(x, z) to road buffers. */
    function addLocalStreet(ax, az, bx, bz, halfW, pos, idx, roadPts) {
      addPolyRoad([[ax, az], [bx, bz]], halfW, pos, idx, roadPts);
    }

    /** Drape a subdivided light concrete ground patch across a grid block between dark roads. */
    function addBlockLot(cx, cz, w, d, angle, lotPos, lotIdx) {
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      const nx = Math.max(2, Math.ceil(w / 28));
      const nz = Math.max(2, Math.ceil(d / 28));
      const base = lotPos.length / 3;
      for (let iz = 0; iz <= nz; iz++) {
        const lz = -d * 0.5 + (iz / nz) * d;
        for (let ix = 0; ix <= nx; ix++) {
          const lx = -w * 0.5 + (ix / nx) * w;
          const wx = cx + lx * ca - lz * sa;
          const wz = cz + lx * sa + lz * ca;
          lotPos.push(wx, groundAt(wx, wz) + 1.65, wz);
        }
      }
      const stride = nx + 1;
      for (let iz = 0; iz < nz; iz++) {
        for (let ix = 0; ix < nx; ix++) {
          const a = base + iz * stride + ix;
          lotIdx.push(a, a + stride, a + 1, a + 1, a + stride, a + stride + 1);
        }
      }
    }

    /** Fill the interior of a curving suburban loop with light concrete ground draped on terrain. */
    function addLoopLot(loopPts, lotPos, lotIdx) {
      if (loopPts.length < 4) return;
      let cx = 0;
      let cz = 0;
      for (const [px, pz] of loopPts) { cx += px; cz += pz; }
      cx /= loopPts.length;
      cz /= loopPts.length;
      const centerIdx = lotPos.length / 3;
      lotPos.push(cx, groundAt(cx, cz) + 1.6, cz);
      for (let i = 0; i < loopPts.length; i++) {
        const [px, pz] = loopPts[i];
        lotPos.push(px, groundAt(px, pz) + 1.6, pz);
      }
      for (let i = 0; i < loopPts.length - 1; i++) {
        lotIdx.push(centerIdx, centerIdx + 2 + i, centerIdx + 1 + i);
      }
      lotIdx.push(centerIdx, centerIdx + 1, centerIdx + loopPts.length);
    }

    /** Organic grid-core + displaced curving-suburb retro-futuristic settlement (matches diagram). */
    function buildSettlement(r, x, z, tier, style, roadPos, roadIdx, roadPts, spinList, lotPos, lotIdx, wy = 0, wxOff = 0, wzOff = 0, targetGrp = null) {
      const grpOut = targetGrp || detailGroup;
      // Expanding ordered grid core pushes curving suburbs outward as settlement size increases.
      const cfg =
        tier === 'metro' ? { cols: 4 + (r() < 0.5 ? 1 : 0), rows: 4, cell: 112, loops: 5 + Math.floor(r() * 2), features: 5 + Math.floor(r() * 3) } :
        tier === 'city'  ? { cols: 3 + (r() < 0.5 ? 1 : 0), rows: 3, cell: 106, loops: 3 + Math.floor(r() * 2), features: 3 + Math.floor(r() * 2) } :
        tier === 'town'  ? { cols: 2, rows: 2, cell: 98, loops: 2 + Math.floor(r() * 2), features: 1 + Math.floor(r() * 2) } :
        { cols: 0, rows: 0, cell: 90, loops: 1 + Math.floor(r() * 2), features: r() < 0.35 ? 1 : 0 };

      const mainA = r() * Math.PI;
      const ca = Math.cos(mainA);
      const sa = Math.sin(mainA);
      const toW = (lx, lz) => [x + lx * ca - lz * sa, z + lx * sa + lz * ca];
      const cell = cfg.cell;
      const halfW = (cfg.cols * cell) * 0.5;
      const halfD = (cfg.rows * cell) * 0.5;
      const placed = [];
      const blds = [];

      // 1. Ordered Inner Grid Core (light concrete blocks framed by dark asphalt roads).
      if (cfg.cols > 0 && cfg.rows > 0) {
        // Horizontal & vertical grid roads.
        for (let ix = 0; ix <= cfg.cols; ix++) {
          const lx = -halfW + ix * cell;
          addLocalStreet(...toW(lx, -halfD), ...toW(lx, halfD), 8.2, roadPos, roadIdx, roadPts);
        }
        for (let iz = 0; iz <= cfg.rows; iz++) {
          const lz = -halfD + iz * cell;
          addLocalStreet(...toW(-halfW, lz), ...toW(halfW, lz), 8.2, roadPos, roadIdx, roadPts);
        }
        // Fill each grid block with light concrete ground + buildings around its perimeter.
        for (let ix = 0; ix < cfg.cols; ix++) {
          for (let iz = 0; iz < cfg.rows; iz++) {
            const lcx = -halfW + (ix + 0.5) * cell;
            const lcz = -halfD + (iz + 0.5) * cell;
            const [bcx, bcz] = toW(lcx, lcz);
            if (landAt(wxOff + bcx, wzOff + bcz) < 3) continue;
            addBlockLot(bcx, bcz, cell + 4, cell + 4, mainA, lotPos, lotIdx);
            const distC = Math.hypot(lcx, lcz);
            const isHeroBlock = ix === Math.floor(cfg.cols / 2) && iz === Math.floor(cfg.rows / 2) && (tier === 'city' || tier === 'metro');
            if (isHeroBlock) continue; // reserved for central spire/dome landmark
            const subN = 2 + Math.floor(r() * 3);
            for (let s = 0; s < subN; s++) {
              const ox = ((s % 2 === 0 ? -1 : 1) * cell * 0.23) + (r() - 0.5) * 10;
              const oz = ((s < 2 ? -1 : 1) * cell * 0.23) + (r() - 0.5) * 10;
              const [bx, bz] = toW(lcx + ox, lcz + oz);
              if (landAt(wxOff + bx, wzOff + bz) < 3) continue;
              const w = 16 + r() * (tier === 'metro' ? 18 : 14);
              const d = 16 + r() * (tier === 'metro' ? 16 : 12);
              const tall = distC < cell * 1.15 ? r() < 0.45 : r() < 0.16;
              const h = tall ? 38 + r() * (tier === 'metro' ? 76 : 44) : 10 + r() * 22;
              const y = groundAt(wxOff + bx, wzOff + bz) - wy;
              placed.push([bx, bz, Math.max(w, d) * 0.55]);
              blds.push({ x: bx, y, z: bz, w, d, h, a: mainA, col: r() < 0.1 ? style.accent : pick(r, style.walls) });
              addArchCol(wxOff + bx, wzOff + bz, Math.max(w, d) * 0.45, wy + y - 4, wy + y + h, 'a building');
            }
          }
        }
      }

      // 2. Curving Suburbs starting from the centre when small and displaced outward by the grid core!
      const baseR = cfg.cols > 0 ? Math.hypot(halfW, halfD) * 0.86 : 0;
      for (let l = 0; l < cfg.loops; l++) {
        const ang = mainA + (l / Math.max(1, cfg.loops)) * Math.PI * 2 + (r() - 0.5) * 0.45;
        const loopDist = baseR + 48 + r() * 95;
        const loopRad = 62 + r() * 58;
        const skew = 0.72 + r() * 0.6;
        const cx = x + Math.cos(ang) * loopDist;
        const cz = z + Math.sin(ang) * loopDist;
        if (landAt(wxOff + cx, wzOff + cz) < 4) continue;
        // Generate organic teardrop/loop curve anchored back toward the town edge.
        const segs = 12;
        const loopPts = [];
        for (let i = 0; i <= segs; i++) {
          const t = (i / segs) * Math.PI * 2;
          const wobble = 1 + 0.16 * Math.sin(t * 2 + l * 1.7) + 0.1 * Math.cos(t * 3 - l);
          const lx = Math.cos(t) * loopRad * wobble;
          const lz = Math.sin(t) * loopRad * skew * wobble;
          loopPts.push([cx + lx * Math.cos(ang) - lz * Math.sin(ang), cz + lx * Math.sin(ang) + lz * Math.cos(ang)]);
        }
        addLoopLot(loopPts, lotPos, lotIdx);
        addPolyRoad(loopPts, 6.4, roadPos, roadIdx, roadPts);
        // Optional winding suburban arterial tail continuing outward into the countryside.
        if (r() < 0.7) {
          const tail = [];
          let tx = cx + Math.cos(ang) * loopRad * 0.9;
          let tz = cz + Math.sin(ang) * loopRad * 0.9;
          let ta = ang + (r() - 0.5) * 0.6;
          for (let k = 0; k < 5; k++) {
            tail.push([tx, tz]);
            ta += (r() - 0.5) * 0.65;
            tx += Math.cos(ta) * (58 + r() * 35);
            tz += Math.sin(ta) * (58 + r() * 35);
            if (landAt(wxOff + tx, wzOff + tz) < 4) break;
          }
          if (tail.length >= 2) addPolyRoad(tail, 5.8, roadPos, roadIdx, roadPts);
        }
        // Scatter low-rise suburban buildings inside & flanking the curving loop.
        const hCount = 4 + Math.floor(r() * 5);
        for (let h = 0; h < hCount; h++) {
          const pt = loopPts[Math.floor((h / hCount) * (loopPts.length - 1))];
          const bx = lerp(cx, pt[0], 0.52 + r() * 0.35);
          const bz = lerp(cz, pt[1], 0.52 + r() * 0.35);
          if (landAt(wxOff + bx, wzOff + bz) < 4) continue;
          if (placed.some(([ox, oz, or]) => Math.hypot(ox - bx, oz - bz) < or + 16)) continue;
          const w = 12 + r() * 14;
          const d = 12 + r() * 12;
          const bh = 8 + r() * 14;
          const y = groundAt(wxOff + bx, wzOff + bz) - wy;
          placed.push([bx, bz, Math.max(w, d) * 0.58]);
          blds.push({ x: bx, y, z: bz, w, d, h: bh, a: Math.atan2(pt[1] - cz, pt[0] - cx), col: pick(r, style.walls) });
          addArchCol(wxOff + bx, wzOff + bz, Math.max(w, d) * 0.44, wy + y - 4, wy + y + bh, 'a building');
        }
      }

      if (blds.length) {
        const mesh = new THREE.InstancedMesh(archBoxGeo(), P(0xffffff, { tex: 'building' }), blds.length);
        const m = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        const s = V();
        const c = new THREE.Color();
        blds.forEach((b, i) => {
          s.set(b.w, b.h + 10, b.d);
          q.setFromAxisAngle(UP, b.a);
          m.compose(tmpV.set(b.x, b.y - 10, b.z), q, s);
          mesh.setMatrixAt(i, m);
          mesh.setColorAt(i, c.setHex(b.col));
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        grpOut.add(mesh);
      }

      // 3. Reused retro-futuristic hero landmarks placed cleanly in the core & outer plazas.
      const featPool = ['collector', 'saucer', 'dome', 'spire', 'vault', 'dish', 'tanks'];
      for (let f = 0; f < cfg.features; f++) {
        const isCenter = f === 0 && (tier === 'city' || tier === 'metro');
        const a = r() * Math.PI * 2;
        const dist = isCenter ? 0 : baseR * 0.55 + r() * 140;
        const fx = x + Math.cos(a) * dist;
        const fz = z + Math.sin(a) * dist;
        if (landAt(wxOff + fx, wzOff + fz) < 6) continue;
        if (!isCenter && placed.some(([ox, oz, or]) => Math.hypot(ox - fx, oz - fz) < or + 32)) continue;
        const fy = groundAt(wxOff + fx, wzOff + fz) - wy;
        const kind = isCenter ? pick(r, ['spire', 'collector', 'dome', 'saucer']) : pick(r, featPool);
        const grp = new THREE.Group();
        grp.position.set(fx, fy - 4, fz);
        if (kind === 'collector') {
          const sc = 0.7 + r() * 0.35;
          addCollectorMonolith(grp, 0, 0, 0, sc, r() * Math.PI * 2, style);
          addArchCol(wxOff + fx, wzOff + fz, 22 * sc, wy + fy - 4, wy + fy + 108 * sc, 'a collector monolith');
          placed.push([fx, fz, 40 * sc]);
        } else if (kind === 'saucer') {
          const rad = 26 + r() * 18;
          const h = 58 + r() * 34;
          addSaucerTower(grp, 0, 0, 0, rad, h, style);
          addArchCol(wxOff + fx, wzOff + fz, rad * 0.55, wy + fy - 4, wy + fy + h + 10, 'an observation tower');
          placed.push([fx, fz, rad * 1.1]);
        } else if (kind === 'dome') {
          const rad = 24 + r() * 18;
          addExpoDome(grp, 0, 0, 0, rad, style, r() < 0.35);
          addArchCol(wxOff + fx, wzOff + fz, rad, wy + fy - 4, wy + fy + rad * 1.15, 'an expo dome');
          placed.push([fx, fz, rad * 1.25]);
        } else if (kind === 'spire') {
          const rad = 28 + r() * 18;
          const h = 72 + r() * 48;
          addHyperSpire(grp, 0, 0, 0, rad, h, style);
          addArchCol(wxOff + fx, wzOff + fz, rad * 0.52, wy + fy - 4, wy + fy + h, 'a spire tower');
          placed.push([fx, fz, rad * 1.2]);
        } else if (kind === 'vault') {
          const hall = new THREE.Mesh(archVaultGeo(), P(pick(r, style.walls), { tex: 'ribbed' }));
          hall.scale.set(36, 26, 44);
          hall.rotation.y = r() * Math.PI;
          grp.add(hall);
          addArchCol(wxOff + fx, wzOff + fz, 22, wy + fy - 4, wy + fy + 24, 'a vaulted hall');
          placed.push([fx, fz, 32]);
        } else if (kind === 'dish') {
          addRadarDish(grp, 0, 0, 0, 0.8 + r() * 0.35, style, spinList);
          addArchCol(wxOff + fx, wzOff + fz, 10, wy + fy - 4, wy + fy + 26, 'a radar dish');
          placed.push([fx, fz, 22]);
        } else {
          for (let t = 0; t < 3; t++) {
            const tank = new THREE.Mesh(archCylGeo(10), P(style.walls[0], { tex: 'concrete' }));
            tank.scale.set(12, 18 + r() * 10, 12);
            tank.position.set(-24 + t * 24, 0, 0);
            grp.add(tank);
          }
          addArchCol(wxOff + fx, wzOff + fz, 26, wy + fy - 4, wy + fy + 24, 'a storage tank');
          placed.push([fx, fz, 36]);
        }
        grpOut.add(grp);
      }
      return { radius: Math.max(180, baseR + 140), count: blds.length };
    }

    /** Intercept-mission city using the same diagram-inspired grid core + displaced curving suburbs. */
    function cityMesh(seed, biomeId, wx = 0, wy = 22, wz = 0) {
      const g = new THREE.Group();
      const r = rng(seed);
      const style = ARCH_STYLES[biomeId || (terrainSpec && terrainSpec.biome) || 'temperate'] || ARCH_STYLES.temperate;
      const roadPos = [];
      const roadIdx = [];
      const lotPos = [];
      const lotIdx = [];
      buildSettlement(r, 0, 0, 'metro', style, roadPos, roadIdx, null, detailSpinners, lotPos, lotIdx, wy, wx, wz, g);
      if (lotPos.length) {
        const lGeo = new THREE.BufferGeometry();
        lGeo.setAttribute('position', new THREE.Float32BufferAttribute(lotPos, 3));
        lGeo.setIndex(lotIdx);
        lGeo.computeVertexNormals();
        ownGeos.push(lGeo);
        const lMesh = new THREE.Mesh(lGeo, lotMat);
        lMesh.position.set(0, -wy, 0);
        lMesh.renderOrder = 0;
        g.add(lMesh);
      }
      if (roadPos.length) {
        const rGeo = new THREE.BufferGeometry();
        rGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
        rGeo.setIndex(roadIdx);
        rGeo.computeVertexNormals();
        ownGeos.push(rGeo);
        const rMesh = new THREE.Mesh(rGeo, roadMat);
        rMesh.position.set(0, -wy, 0);
        rMesh.renderOrder = 1;
        g.add(rMesh);
      }
      return g;
    }

    /** Retro-futuristic airport / spaceport with runways, star terminal, control tower & hex pads. */
    function buildAirportComplex(r, x, z, heading, style, spinList) {
      const g = new THREE.Group();
      const { baseY, skirtH } = rectElevation(x, z, heading, 340, 500);
      g.position.set(x, baseY, z);
      g.rotation.y = heading;

      const runMat = P(style.runway, { tex: 'runway' });
      const deckMat = P(style.deck, { tex: 'plaza' });
      const lineMat = B(0xf2f0e6);
      const beaconMat = B(style.glow);
      const accentMat = P(style.accent, { tex: 'concrete' });
      const wallMat = P(style.walls[0], { tex: 'concrete' });

      // Main runway (960m x 54m) with concrete foundation skirt, top flush at y = 0.
      const runLen = 960;
      const runW = 54;
      const run = new THREE.Mesh(archBoxGeo(), runMat);
      run.scale.set(runW, skirtH, runLen);
      run.position.set(0, -skirtH, 0);
      g.add(run);
      // Centerline dashes & threshold piano keys.
      for (let dz = -runLen * 0.42; dz <= runLen * 0.42; dz += 58) {
        const dash = new THREE.Mesh(archBoxGeo(), lineMat);
        dash.scale.set(2.4, 0.5, 26);
        dash.position.set(0, 0.1, dz);
        g.add(dash);
      }
      for (const end of [-1, 1]) {
        for (let k = -2; k <= 2; k++) {
          const bar = new THREE.Mesh(archBoxGeo(), lineMat);
          bar.scale.set(3.2, 0.55, 22);
          bar.position.set(k * 9, 0.1, end * (runLen * 0.46));
          g.add(bar);
        }
      }
      // Glowing runway edge beacons.
      for (let dz = -runLen * 0.46; dz <= runLen * 0.46; dz += 92) {
        for (const side of [-1, 1]) {
          const b = new THREE.Mesh(archBoxGeo(), beaconMat);
          b.scale.set(2.6, 2.2, 2.6);
          b.position.set(side * (runW * 0.52), 0.1, dz);
          g.add(b);
        }
      }

      // Secondary cross runway / taxiway (540m x 36m).
      const cross = new THREE.Mesh(archBoxGeo(), deckMat);
      cross.scale.set(540, skirtH - 0.3, 36);
      cross.position.set(0, -skirtH, -110);
      g.add(cross);

      // Central star/cross-shaped terminal apron.
      const apron = new THREE.Mesh(archCylGeo(6), deckMat);
      apron.scale.set(95, skirtH - 0.15, 95);
      apron.position.set(125, -skirtH, -110);
      g.add(apron);

      // Sweeping curved crescent wing terminal + curved sail control tower (inspired by Image 1).
      const tx = 125;
      const tz = -110;
      const crescWing = new THREE.Mesh(archCrescentGeo(0.62, 1.0, Math.PI * 0.72), P(style.walls[0], { tex: 'ribbed' }));
      crescWing.scale.set(112, 18, 112);
      crescWing.position.set(tx + 18, -0.1, tz);
      crescWing.rotation.y = Math.PI * 0.92;
      g.add(crescWing);
      // Sweeping gull-wing tinted glass canopy arching over the terminal.
      const canopy = new THREE.Mesh(archWingGeo(), P(style.glass, { tex: 'dome', shininess: 90, specular: 0x99ccff }));
      canopy.scale.set(66, 26, 98);
      canopy.position.set(tx - 10, 0.2, tz);
      canopy.rotation.y = Math.PI * 0.5;
      g.add(canopy);
      // Sleek elevated monorail/access pier running out along the runway flank.
      const pier = new THREE.Mesh(archBoxGeo(), P(style.walls[1], { tex: 'concrete' }));
      pier.scale.set(8, 11, 360);
      pier.position.set(42, -0.1, tz + 195);
      g.add(pier);
      const pierTop = new THREE.Mesh(archBoxGeo(), beaconMat);
      pierTop.scale.set(2.2, 1.2, 356);
      pierTop.position.set(42, 10.8, tz + 195);
      g.add(pierTop);
      // Tall sweeping curved sail control tower rising at the terminal apex.
      const sailCtl = new THREE.Mesh(archSailGeo(), P(style.walls[0], { tex: 'ribbed' }));
      sailCtl.scale.set(24, 82, 36);
      sailCtl.position.set(tx + 24, -0.1, tz - 58);
      sailCtl.rotation.y = Math.PI * 0.5;
      g.add(sailCtl);
      const ctlGlow = new THREE.Mesh(archBoxGeo(), beaconMat);
      ctlGlow.scale.set(16, 48, 2.2);
      ctlGlow.position.set(tx + 24, 24, tz - 52);
      g.add(ctlGlow);

      // Rounded vaulted hangars flanking the apron.
      for (let i = 0; i < 3; i++) {
        const hz = 25 + i * 54;
        const hPad = new THREE.Mesh(archBoxGeo(), deckMat);
        hPad.scale.set(62, skirtH - 0.3, 54);
        hPad.position.set(135, -skirtH, hz);
        g.add(hPad);
        const hangar = new THREE.Mesh(archVaultGeo(), P(style.walls[i % style.walls.length], { tex: 'ribbed' }));
        hangar.scale.set(42, 34, 48);
        hangar.position.set(135, -0.2, hz);
        g.add(hangar);
        const trim = new THREE.Mesh(archBoxGeo(), accentMat);
        trim.scale.set(4, 2.5, 48);
        trim.position.set(114, -0.2, hz);
        g.add(trim);
      }

      // Hexagonal sunken/bermed launch & gate pads connected by taxiways (inspired by Image 3).
      const hexCoords = [
        [-195, -195],
        [-225, 110],
        [285, 65],
        [255, -245],
      ];
      const padCount = 3 + (r() < 0.55 ? 1 : 0);
      for (let i = 0; i < padCount; i++) {
        const [hx, hz] = hexCoords[i];
        // Connecting taxiway strip to the terminal hub.
        const dx = hx - tx;
        const dz = hz - tz;
        const dist = Math.hypot(dx, dz);
        const tax = new THREE.Mesh(archBoxGeo(), deckMat);
        tax.scale.set(14, skirtH - 0.5, dist);
        tax.position.set(tx + dx * 0.5, -skirtH, tz + dz * 0.5);
        tax.rotation.y = Math.atan2(dx, dz);
        g.add(tax);
        // Inner dark tarmac hex floor.
        const floor = new THREE.Mesh(archCylGeo(6), runMat);
        floor.scale.set(46, skirtH - 0.3, 46);
        floor.position.set(hx, -skirtH, hz);
        g.add(floor);
        // Raised concrete hexagonal berm ring.
        const berm = new THREE.Mesh(archHexRingGeo(), wallMat);
        berm.scale.set(56, 12, 56);
        berm.position.set(hx, -0.3, hz);
        g.add(berm);
        // Glowing pad beacon accent ring.
        const padGlow = new THREE.Mesh(archCylGeo(6), beaconMat);
        padGlow.scale.set(16, 0.8, 16);
        padGlow.position.set(hx, -0.1, hz);
        g.add(padGlow);
      }

      // Perimeter rotating radar beacon tower on its own plinth.
      const radPad = new THREE.Mesh(archCylGeo(8), deckMat);
      radPad.scale.set(22, skirtH - 0.3, 22);
      radPad.position.set(-130, -skirtH, 260);
      g.add(radPad);
      addRadarDish(g, -130, -0.2, 260, 0.95, style, spinList);
      return g;
    }

    /** Retro-futuristic power generation complex differing by biome (thermal, solar, wind, fusion). */
    function buildPowerComplex(r, x, z, style, kind, spinList) {
      const g = new THREE.Group();
      const padRad = 198;
      const { baseY, skirtH } = padElevation(x, z, padRad);
      g.position.set(x, baseY, z);
      const deckMat = P(style.deck, { tex: 'plaza' });
      const wallMat = P(style.walls[0], { tex: 'concrete' });
      const ribMat = P(style.walls[0], { tex: 'ribbed' });
      const frameMat = P(style.frame, { tex: 'concrete' });
      const accentMat = P(style.accent, { tex: 'concrete' });
      const glowMat = B(style.glow);

      // Sweeping circular terrace pad seated cleanly above uphill terrain, skirted downhill.
      const pad = new THREE.Mesh(archCylGeo(18), deckMat);
      pad.scale.set(padRad, skirtH, padRad);
      pad.position.set(0, -skirtH, 0);
      g.add(pad);
      // Inner landscaped roundabout.
      const court = new THREE.Mesh(archCylGeo(16), P(style.lawn, { tex: 'turf' }));
      court.scale.set(62, 1.2, 62);
      court.position.set(0, 0.05, 0);
      g.add(court);

      if (kind === 'solar') {
        // Concentrated solar receiver tower with glowing focal crown + concentric mirror arcs.
        const tower = new THREE.Mesh(archTaperGeo(0.55, 10), ribMat);
        tower.scale.set(22, 118, 22);
        tower.position.set(0, 0.2, 0);
        g.add(tower);
        const core = new THREE.Mesh(archCylGeo(12), B(0xfff4d0));
        core.scale.set(14, 18, 14);
        core.position.set(0, 113, 0);
        g.add(core);
        const cap = new THREE.Mesh(archDomeGeo(10), accentMat);
        cap.scale.set(15, 8, 15);
        cap.position.set(0, 131, 0);
        g.add(cap);
        // Concentric arcs of angled reflective heliostat mirrors with PSX solar cell grid.
        const mirrorGeo = archBoxGeo();
        const mirrorMat = P(0x8ec4df, { tex: 'solar', shininess: 95, specular: 0xffffff });
        const rings = [
          { rad: 78, count: 14 },
          { rad: 122, count: 20 },
          { rad: 162, count: 24 },
        ];
        const total = rings.reduce((a, ring) => a + ring.count, 0);
        const mirrors = new THREE.InstancedMesh(mirrorGeo, mirrorMat, total);
        const m = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        const eul = new THREE.Euler();
        const s = V(16, 1.5, 12);
        let idx = 0;
        for (const ring of rings) {
          for (let i = 0; i < ring.count; i++) {
            const a = (i / ring.count) * Math.PI * 2;
            eul.set(0.42, -a + Math.PI / 2, 0, 'YXZ');
            q.setFromEuler(eul);
            m.compose(tmpV.set(Math.cos(a) * ring.rad, 6.5, Math.sin(a) * ring.rad), q, s);
            mirrors.setMatrixAt(idx++, m);
          }
        }
        mirrors.instanceMatrix.needsUpdate = true;
        g.add(mirrors);
        // Curved control building at the southern rim.
        const hall = new THREE.Mesh(archCrescentGeo(0.72, 1.0, Math.PI * 0.52), ribMat);
        hall.scale.set(175, 22, 175);
        hall.position.set(0, 0.1, 0);
        hall.rotation.y = Math.PI * 0.75;
        g.add(hall);
      } else if (kind === 'wind') {
        // Arc of 5 sleek retro-futuristic wind turbines + domed geothermal substation.
        for (let i = 0; i < 5; i++) {
          const a = -1.1 + i * 0.55;
          const wx = Math.cos(a) * 140;
          const wz = Math.sin(a) * 140;
          const mast = new THREE.Mesh(archTaperGeo(0.42, 8), wallMat);
          mast.scale.set(6.5, 118, 6.5);
          mast.position.set(wx, 0.2, wz);
          g.add(mast);
          const hub = new THREE.Group();
          hub.position.set(wx, 117, wz);
          hub.rotation.y = a + Math.PI * 0.5;
          const nac = new THREE.Mesh(archCylGeo(8), P(style.walls[1], { tex: 'concrete' }));
          nac.scale.set(6, 18, 6);
          nac.rotation.x = Math.PI / 2;
          nac.position.set(0, 0, -9);
          hub.add(nac);
          const rotor = new THREE.Group();
          rotor.position.set(0, 0, 9);
          const nose = new THREE.Mesh(archSphereGeo(6), accentMat);
          nose.scale.setScalar(3.6);
          rotor.add(nose);
          for (let b = 0; b < 3; b++) {
            const blade = new THREE.Mesh(archBladeGeo(), wallMat);
            blade.scale.set(36, 46, 26);
            blade.rotation.z = (b / 3) * Math.PI * 2;
            rotor.add(blade);
          }
          rotor.rotation.z = r() * Math.PI * 2;
          hub.add(rotor);
          g.add(hub);
          if (spinList) spinList.push({ obj: rotor, axis: 'z', speed: 0.9 + r() * 0.5 });
        }
        // Central geothermal/grid substation dome.
        addExpoDome(g, 0, 0.5, 0, 42, style, false);
        const stack = new THREE.Mesh(archCylGeo(10), frameMat);
        stack.scale.set(10, 54, 10);
        stack.position.set(-68, 0.2, -38);
        g.add(stack);
        const capGlow = new THREE.Mesh(archCylGeo(8), glowMat);
        capGlow.scale.set(10.5, 2.4, 10.5);
        capGlow.position.set(-68, 54, -38);
        g.add(capGlow);
      } else if (kind === 'fusion') {
        // Spherical containment dome reactor flanked by twin flared condensers & storage tanks.
        addExpoDome(g, 0, 0.5, 0, 56, style, true);
        // Glowing equatorial plasma containment ring.
        const ring = new THREE.Mesh(archCylGeo(16), glowMat);
        ring.scale.set(60, 5.5, 60);
        ring.position.set(0, 49, 0);
        g.add(ring);
        // Radial structural buttress legs.
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const leg = new THREE.Mesh(archBoxGeo(), frameMat);
          leg.scale.set(10, 44, 24);
          leg.position.set(Math.cos(a) * 58, 0.2, Math.sin(a) * 58);
          leg.rotation.y = -a + Math.PI / 2;
          g.add(leg);
        }
        for (const side of [-1, 1]) {
          const cooler = new THREE.Mesh(archCoolerGeo(), P(style.walls[1], { tex: 'concrete', side: THREE.DoubleSide }));
          cooler.scale.set(34, 86, 34);
          cooler.position.set(side * 112, 0.2, -46);
          g.add(cooler);
          const rim = new THREE.Mesh(archCylGeo(12), glowMat);
          rim.scale.set(25, 2.8, 25);
          rim.position.set(side * 112, 84, -46);
          g.add(rim);
        }
        const tankMat = P(style.walls[2], { tex: 'concrete' });
        for (let i = 0; i < 3; i++) {
          const tank = new THREE.Mesh(archCylGeo(10), tankMat);
          tank.scale.set(16, 26, 16);
          tank.position.set(-48 + i * 48, 0.2, 108);
          g.add(tank);
        }
      } else {
        // 'thermal' — sweeping hillside industrial campus inspired directly by Image 1.
        const hall = new THREE.Mesh(archCrescentGeo(0.58, 1.0, Math.PI * 0.78), ribMat);
        hall.scale.set(126, 38, 126);
        hall.position.set(0, 0.2, 0);
        hall.rotation.y = 0.25;
        g.add(hall);
        // Dark glazed band along the curved hall.
        const glassBand = new THREE.Mesh(archCrescentGeo(0.96, 1.01, Math.PI * 0.74), P(style.glass, { tex: 'building' }));
        glassBand.scale.set(126, 10, 126);
        glassBand.position.set(0, 18, 0);
        glassBand.rotation.y = 0.25;
        g.add(glassBand);
        // Row of tall vertical smokestacks / cooling chimneys rising behind the hall.
        for (let i = 0; i < 4; i++) {
          const sx = -84 + i * 42;
          const sz = -78 - Math.abs(i - 1.5) * 8;
          const stH = i === 1 ? 116 : 92;
          const stack = new THREE.Mesh(archTaperGeo(0.76, 10), P(style.walls[i === 1 ? 2 : 1], { tex: 'concrete' }));
          stack.scale.set(i === 1 ? 16 : 12, stH, i === 1 ? 16 : 12);
          stack.position.set(sx, 0.2, sz);
          g.add(stack);
          const cap = new THREE.Mesh(archCylGeo(10), accentMat);
          cap.scale.set(i === 1 ? 13 : 9.5, 4.5, i === 1 ? 13 : 9.5);
          cap.position.set(sx, stH - 6, sz);
          g.add(cap);
        }
        // Twin hyperbolic cooling towers on the opposite arc.
        for (let i = 0; i < 2; i++) {
          const cooler = new THREE.Mesh(archCoolerGeo(), wallMat);
          cooler.scale.set(28, 74, 28);
          cooler.position.set(105 + i * 32, 0.2, -55 + i * 62);
          g.add(cooler);
        }
        // Domed circular pavilion + perimeter radio dish.
        addExpoDome(g, -110, 0.2, 95, 30, style, false);
        addRadarDish(g, 78, 0.2, 125, 0.85, style, spinList);
      }
      return g;
    }

    /** Retro-futuristic research/university campus with crescent hall, dome & skywalks. */
    function buildCampusComplex(r, x, z, style, spinList) {
      const g = new THREE.Group();
      const padRad = 188;
      const { baseY, skirtH } = padElevation(x, z, padRad);
      g.position.set(x, baseY, z);
      const deckMat = P(style.deck, { tex: 'plaza' });
      const wallMat = P(style.walls[0], { tex: 'ribbed' });
      const accentMat = P(style.accent, { tex: 'concrete' });

      // Circular terraced concrete plaza.
      const plaza = new THREE.Mesh(archCylGeo(18), deckMat);
      plaza.scale.set(padRad, skirtH, padRad);
      plaza.position.set(0, -skirtH, 0);
      g.add(plaza);
      // Inner courtyard lawn or reflecting pool.
      const isPool = style.roofStyle === 'canopy';
      const pool = new THREE.Mesh(archCylGeo(14), P(isPool ? style.pool : style.lawn, { tex: isPool ? 'pool' : 'turf' }));
      pool.scale.set(82, 1.2, 82);
      pool.position.set(0, 0.05, 0);
      g.add(pool);

      // Sweeping curved crescent academic hall.
      const hall = new THREE.Mesh(archCrescentGeo(0.68, 1.0, Math.PI * 0.85), wallMat);
      hall.scale.set(145, 28, 145);
      hall.position.set(0, 0.2, 0);
      hall.rotation.y = r() * Math.PI * 2;
      g.add(hall);
      const band = new THREE.Mesh(archCrescentGeo(0.98, 1.02, Math.PI * 0.82), P(style.glass, { tex: 'building' }));
      band.scale.set(145, 7, 145);
      band.position.set(0, 13, 0);
      band.rotation.y = hall.rotation.y;
      g.add(band);

      // Domed auditorium / observatory pavilion.
      addExpoDome(g, 0, 0.5, 0, 36, style, false);
      // Tall accent science tower + attached monolith core.
      const tower = new THREE.Mesh(archBoxGeo(), P(style.walls[1], { tex: 'building' }));
      tower.scale.set(24, 72, 20);
      tower.position.set(-72, 0.2, -64);
      g.add(tower);
      const core = new THREE.Mesh(archBoxGeo(), accentMat);
      core.scale.set(8, 86, 12);
      core.position.set(-56, 0.2, -64);
      g.add(core);

      // Radiating covered skywalks leading to smaller satellite pavilions.
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.4;
        const px = Math.cos(a) * 145;
        const pz = Math.sin(a) * 145;
        const walk = new THREE.Mesh(archBoxGeo(), P(style.frame, { tex: 'concrete' }));
        walk.scale.set(7, 8, 118);
        walk.position.set(px * 0.52, 5, pz * 0.52);
        walk.rotation.y = Math.atan2(px, pz);
        g.add(walk);
        const pod = new THREE.Mesh(archCylGeo(6), wallMat);
        pod.scale.set(22, 18, 22);
        pod.position.set(px, 0.2, pz);
        g.add(pod);
        const trim = new THREE.Mesh(archCylGeo(6), accentMat);
        trim.scale.set(23, 2.4, 23);
        trim.position.set(px, 18.2, pz);
        g.add(trim);
      }

      // Perimeter radio telescope dish.
      addRadarDish(g, 110, 0.2, 95, 0.9, style, spinList);
      return g;
    }

    // ---------------------------------------------------------------- forests, roads, villages
    // Scenery only: nothing here collides. Roads are found with A* over the height grid, so they
    // wind along valleys and never cross water; trees are instanced cones in the forest patches.
    const detailGroup = new THREE.Group();
    scene.add(detailGroup);
    const ownGeos = []; // geometry built per sortie, freed on the next build
    // Dark asphalt roads draped sharply over lighter greyish-white concrete block ground fills.
    const roadMat = keep(new THREE.MeshLambertMaterial({ color: 0x50504b, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10 }));
    const lotMat = keep(new THREE.MeshLambertMaterial({ color: 0xd0cfc7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    // Trees and bushes are layered cards, in the manner of late-90s console foliage: crossed
    // upright cards and flat ones at several heights, cut out of a pixel-art leaf atlas. Leaf
    // edges are part-covered, so they stipple; far off, leaves fill in solid, so a distant forest
    // doesn't turn to lace. Normals point out from the middle of the crown, so a tree shades like
    // a round mass, and the tops sway a little in the wind.
    const leafAtlas = canvasTexture((g, s) => {
      const r = rng(29);
      const img = g.createImageData(s, s);
      const put = (x, y, tone, alpha) => {
        const o = (y * s + x) * 4;
        img.data[o] = img.data[o + 1] = img.data[o + 2] = tone;
        img.data[o + 3] = alpha;
      };
      // How much leaf a pixel holds (0 none, 1 deep inside) becomes solid, a stippled fringe or a gap.
      const leaf = (x, y, d, shade) => {
        if (d <= 0) return;
        if (d > 0.3) {
          if (r() < 0.04) return put(x, y, 150, 255); // a dark gap between leaves
          put(x, y, Math.round((170 + r() * 85) * shade), 255);
        } else if (r() < 0.75) put(x, y, Math.round((185 + r() * 70) * shade), Math.round(70 + (d / 0.3) * 120));
      };
      // Left half: a conifer bough, drooping layers widening towards the bottom.
      for (let y = 0; y < s; y++) {
        const k = y / (s - 1);
        const band = (y % 11) / 10;
        const w = 15.5 * Math.pow(k, 0.85) * (0.72 + 0.28 * band) + 1;
        for (let x = 0; x < 32; x++) leaf(x, y, 1 - Math.abs(x - 15.5 + (r() - 0.5) * 1.6) / w, 1 - band * 0.2);
      }
      // Top right: a broadleaf clump, dense overlapping leaf clusters.
      const lumps = [];
      for (let i = 0; i < 26; i++) {
        const a = r() * Math.PI * 2;
        const rr = Math.pow(r(), 0.55) * 10.5;
        lumps.push([48 + Math.cos(a) * rr, 17 + Math.sin(a) * rr * 0.78, 3.0 + r() * 3.4]);
      }
      for (let y = 0; y < 32; y++) {
        for (let x = 32; x < 64; x++) {
          let d = 0;
          let clumpShade = 1.0;
          for (const [lx, ly, lr] of lumps) {
            const v = 1 - Math.hypot((x - lx) * 0.9, (y - ly) * 1.15) / lr;
            if (v > d) {
              d = v;
              clumpShade = 0.76 + 0.34 * Math.min(1, v * 2.4);
            }
          }
          const val = d * 1.45 - (r() - 0.5) * 0.22;
          if (val > 0.22) {
            const vertShade = 1.08 - Math.max(0, y - 6) / 36;
            const gap = val > 0.45 && r() < 0.05 ? 0.72 : 1.0;
            put(x, y, Math.min(255, Math.round((165 + r() * 85) * clumpShade * vertShade * gap)), 255);
          }

        }
      }
      // Middle right: a round canopy seen from above, dense and bushy.
      for (let y = 32; y < 56; y++) {
        for (let x = 32; x < 64; x++) {
          const a = Math.atan2(y - 44, x - 48);
          const rim = 12.2 + Math.sin(a * 7) * 1.1 + Math.cos(a * 11) * 0.7 + (r() - 0.5) * 1.2;
          const d = (1 - Math.hypot(x - 48, y - 44) / rim) * 1.65 - (r() - 0.5) * 0.2;
          if (d > 0.24) {
            const domeShade = 0.8 + 0.28 * Math.min(1, d);
            put(x, y, Math.min(255, Math.round((170 + r() * 80) * domeShade)), 255);
          }

        }
      }
      // Bottom right: bark.
      for (let y = 56; y < 64; y++) for (let x = 32; x < 64; x++) put(x, y, Math.round(150 + r() * 60 - ((x + y) % 3 === 0 ? 30 : 0)), 255);
      g.putImageData(img, 0, 0);
    }, 64);
    leafAtlas.wrapS = leafAtlas.wrapT = THREE.ClampToEdgeWrapping;
    leafAtlas.magFilter = THREE.NearestFilter;
    // Atlas regions as [u0, v0, u1, v1] (v up).
    const ATLAS = { bough: [0.01, 0, 0.49, 1], clump: [0.51, 0.5, 0.99, 1], top: [0.51, 0.125, 0.99, 0.5], bark: [0.52, 0.01, 0.98, 0.12] };

    /** Builds a foliage geometry from cards. Each card is four corners, an atlas region and a crown centre for its normals. */
    function foliage(build) {
      const pos = [];
      const nor = [];
      const uv = [];
      const bark = [];
      const idx = [];
      const card = (corners, region, centreY, isBark = false) => {
        const base = pos.length / 3;
        const [u0, v0, u1, v1] = ATLAS[region];
        const uvs = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
        corners.forEach(([x, y, z], i) => {
          pos.push(x, y, z);
          const n = isBark ? V(x, 0, z) : V(x, (y - centreY) * 1.2 + 0.45, z);
          if (n.lengthSq() < 1e-6) n.set(0, 1, 0);
          n.normalize();
          nor.push(n.x, n.y, n.z);
          uv.push(...uvs[i]);
          bark.push(isBark ? 1 : 0);
        });
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      };
      /** An upright card across the axis at angle a, centred on (cx, cz), from y0 to y1, r either side. */
      const upright = (a, cx, cz, r, y0, y1, region, centreY) => {
        const dx = Math.cos(a) * r;
        const dz = Math.sin(a) * r;
        card([[cx - dx, y0, cz - dz], [cx + dx, y0, cz + dz], [cx + dx, y1, cz + dz], [cx - dx, y1, cz - dz]], region, centreY);
      };
      /** A flat card at height y, half-size r, turned by a. */
      const flat = (a, cx, cz, r, y, region, centreY) => {
        const c = Math.cos(a) * r;
        const sn = Math.sin(a) * r;
        card([[cx - c + sn, y, cz - sn - c], [cx + c + sn, y, cz + sn - c], [cx + c - sn, y, cz + sn + c], [cx - c - sn, y, cz - sn + c]], region, centreY);
      };
      const trunk = (r, top) => {
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + 0.4;
          const b = ((i + 1) / 4) * Math.PI * 2 + 0.4;
          card([[Math.cos(a) * r, 0, Math.sin(a) * r], [Math.cos(b) * r, 0, Math.sin(b) * r], [Math.cos(b) * r * 0.6, top, Math.sin(b) * r * 0.6], [Math.cos(a) * r * 0.6, top, Math.sin(a) * r * 0.6]], 'bark', 0, true);
        }
      };
      build({ upright, flat, trunk });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('bark', new THREE.Float32BufferAttribute(bark, 1));
      g.setIndex(idx);
      return g;
    }
    /** A conifer, 1 wide (radius) and 1 tall: tiers of crossed boughs, narrowing upwards. */
    const coniferGeo = (low) =>
      G(`conifer-${low}`, () =>
        foliage(({ upright, flat, trunk }) => {
          if (!low) trunk(0.07, 0.45);
          const tiers = low ? 2 : 4;
          for (let i = 0; i < tiers; i++) {
            const k = i / tiers;
            const y0 = 0.08 + k * 0.62;
            const y1 = y0 + (low ? 0.6 : 0.4);
            const r = 1 - k * 0.7;
            const a = i * 0.9;
            const mid = (y0 + y1) / 2;
            upright(a, 0, 0, r, y0, y1, 'bough', mid);
            upright(a + Math.PI / 2, 0, 0, r, y0, y1, 'bough', mid);
            flat(a + Math.PI / 4, 0, 0, r * 0.85, y0 + (y1 - y0) * 0.3, 'top', mid);
          }
          upright(0.3, 0, 0, 0.25, 0.72, 1, 'bough', 0.86);
          upright(0.3 + Math.PI / 2, 0, 0, 0.25, 0.72, 1, 'bough', 0.86);
        }),
      );
      /** A broadleaf tree, 1 wide and 1 tall: a trunk under a bushy, squashed-sphere crown. */
        /** Four pre-generated broadleaf silhouettes: 0=round oak, 1=wide umbrella, 2=tall elm, 3=asymmetric twin-crown. */
    const BROADLEAF_VARIANTS = 4;
    const broadleafGeo = (low, variant = 0) =>
      G(`broadleaf-${low}-${variant}`, () =>
        foliage(({ upright, flat, trunk }) => {
          const vanes = low ? 3 : 4;
          if (variant === 1) {
            // Wide flat-topped umbrella (savanna / coastal)
            const c = 0.56;
            if (!low) trunk(0.08, 0.58);
            for (let i = 0; i < vanes; i++) upright((i * Math.PI) / vanes, 0, 0, 1.15, 0.44, 0.88, 'clump', c);
            flat(0.2, 0, 0, 1.12, 0.54, 'top', c);
            flat(1.1, 0, 0, 1.05, 0.70, 'top', c);
            if (low) return;
            flat(2.0, 0, 0, 0.82, 0.82, 'top', c);
            upright(0.5, 0.46, 0.24, 0.58, 0.46, 0.84, 'clump', c);
            upright(2.1, -0.44, -0.26, 0.56, 0.46, 0.84, 'clump', c);
          } else if (variant === 2) {
            // Taller, fuller woodland crown
            const c = 0.66;
            if (!low) trunk(0.09, 0.44);
            for (let i = 0; i < vanes; i++) upright((i * Math.PI) / vanes + 0.2, 0, 0, 0.86, 0.28, 1.12, 'clump', c);
            flat(0.3, 0, 0, 0.84, 0.44, 'top', c);
            flat(1.2, 0, 0, 0.82, 0.68, 'top', c);
            if (low) return;
            flat(2.1, 0, 0, 0.68, 0.92, 'top', c);
            upright(0.3, 0.28, 0.20, 0.50, 0.36, 0.96, 'clump', c);
            upright(1.9, -0.28, -0.22, 0.50, 0.52, 1.06, 'clump', c);
          } else if (variant === 3) {
            // Asymmetric wind-swept / twin-lobe crown
            const c = 0.62;
            if (!low) trunk(0.09, 0.50);
            for (let i = 0; i < vanes; i++) upright((i * Math.PI) / vanes, 0.08, -0.04, 0.96, 0.34, 0.96, 'clump', c);
            flat(0.4, 0.10, -0.05, 0.92, 0.48, 'top', c);
            flat(1.4, -0.08, 0.06, 0.84, 0.68, 'top', c);
            if (low) return;
            upright(0.6, 0.44, 0.18, 0.58, 0.42, 0.94, 'clump', c);
            upright(2.2, -0.38, -0.24, 0.52, 0.32, 0.80, 'clump', c);
            flat(2.3, 0.22, 0.12, 0.66, 0.86, 'top', c);
          } else {
            // Variant 0: Classic bushy squashed sphere
            const c = 0.62;
            if (!low) trunk(0.09, 0.52);
            for (let i = 0; i < vanes; i++) upright((i * Math.PI) / vanes, 0, 0, 1.0, 0.34, 0.98, 'clump', c);
            flat(0.2, 0, 0, 0.96, 0.48, 'top', c);
            flat(1.0, 0, 0, 0.92, 0.66, 'top', c);
            if (low) return;
            flat(1.8, 0, 0, 0.74, 0.84, 'top', c);
            upright(0.4, 0.36, 0.22, 0.54, 0.42, 0.90, 'clump', c);
            upright(0.4 + Math.PI / 2, -0.34, -0.24, 0.52, 0.40, 0.88, 'clump', c);
            upright(1.2, -0.32, 0.28, 0.50, 0.44, 0.90, 'clump', c);
            upright(1.2 + Math.PI / 2, 0.32, -0.28, 0.50, 0.44, 0.90, 'clump', c);
          }
        }),
      );


    /** A bush, 1 wide and 1 tall. */
    const bushGeo = G('bush', () =>
      foliage(({ upright, flat }) => {
        upright(0.2, 0, 0, 1, 0, 1, 'clump', 0.4);
        upright(0.2 + Math.PI / 2, 0, 0, 1, 0, 1, 'clump', 0.4);
        flat(0.9, 0, 0, 0.85, 0.55, 'top', 0.4);
      }),
    );
    const foliageU = {
      map: { value: leafAtlas },
      sunDir: { value: skyUniforms.sunDir.value },
      sunCol: { value: new THREE.Color() },
      skyCol: { value: new THREE.Color() },
      groundCol: { value: new THREE.Color() },
    };
    // Detail by distance: a tree within `lodR` of the camera is drawn by the near batch with the
    // layered model; beyond it, by the far batch with a few crossed cards (it is only a few
    // pixels tall there). Each batch drops the other's trees in its vertex shader. Bushes have
    // only a near batch.
    const foliageMaterial = (side, lodR) =>
      keep(
        new THREE.ShaderMaterial({
          uniforms: { ...fxU, ...foliageU, lodSide: { value: side }, lodR },
          side: THREE.DoubleSide,
          vertexShader: `attribute float bark; uniform float time; uniform float fogNear; uniform float fogFar; uniform float lodSide; uniform float lodR;
          varying vec2 vUv; varying vec3 vN; varying vec3 vTint; varying float vBark; varying float vFog; varying float vDist;
          void main(){
            vec3 instPos = instanceMatrix[3].xyz;
            float camDist = distance(instPos, cameraPosition);
            if (lodSide * (camDist - lodR) > 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
            vec3 p = position;
            vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
            // Skip wind trig math for distant trees (> 900m)
            if (camDist < 900.0) {
              float phase = instPos.x * 0.013 + instPos.z * 0.017;
              float sway = p.y * p.y * (1.0 - bark);
              w.x += sin(time * 1.3 + phase) * sway * 0.35;
              w.z += cos(time * 1.1 + phase) * sway * 0.25;
            }
            vec4 mv = viewMatrix * w;
            gl_Position = projectionMatrix * mv;
            mat3 m = mat3(modelMatrix * instanceMatrix);
            vN = normalize(m * (normal / vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2]))));
            #ifdef USE_INSTANCING_COLOR
            vTint = instanceColor;
            #else
            vTint = vec3(1.0);
            #endif
            vUv = uv; vBark = bark; vDist = -mv.z; vFog = smoothstep(fogNear, fogFar, -mv.z); }`,
          fragmentShader: `uniform sampler2D map; uniform vec3 sunDir; uniform vec3 sunCol; uniform vec3 skyCol; uniform vec3 groundCol; uniform vec3 fogColor;
          varying vec2 vUv; varying vec3 vN; varying vec3 vTint; varying float vBark; varying float vFog; varying float vDist;
          ${STIPPLE}
          void main(){
            vec4 t = texture2D(map, vUv);
            STIPPLE_CUT(min(1.0, t.a * (1.0 + vDist / 650.0)))
            vec3 n = normalize(vN);
            vec3 light = (mix(groundCol, skyCol, n.y * 0.5 + 0.5) + sunCol * max(dot(n, normalize(sunDir)), 0.0)) * 1.35;
            vec3 col = t.rgb * mix(vTint, vec3(0.42, 0.34, 0.27), vBark) * light;
            gl_FragColor = vec4(mix(col, fogColor, vFog), 1.0); }`,
        }),
      );

    const treeLod = { value: 1800 };
    const bushLod = { value: 1600 };
    const LOD_MARGIN = 450;
    const foliageNear = foliageMaterial(1, treeLod);
    const foliageFar = foliageMaterial(-1, treeLod);
    const bushNear = foliageMaterial(1, bushLod);
    /** A conifer far off: two crossed boughs, the whole height. */
    const coniferFarGeo = G('conifer-far', () =>
      foliage(({ upright }) => {
        upright(0.4, 0, 0, 1, 0, 1, 'bough', 0.5);
        upright(0.4 + Math.PI / 2, 0, 0, 1, 0, 1, 'bough', 0.5);
      }),
    );
    /** A broadleaf tree far off: crossed clumps and two flat canopies. */
    const broadleafFarGeo = G('broadleaf-far', () =>
      foliage(({ upright, flat }) => {
        upright(0.2, 0, 0, 1.0, 0.32, 0.98, 'clump', 0.62);
        upright(0.2 + Math.PI / 2, 0, 0, 1.0, 0.32, 0.98, 'clump', 0.62);
        flat(0.6, 0, 0, 0.94, 0.52, 'top', 0.62);
        flat(1.4, 0, 0, 0.80, 0.74, 'top', 0.62);
      }),
    );
    /** Lo-fi multi-tree elliptical copse chunks: elongated along X with stacked rounded crowns. */
    const groveGeo = (low, conifer = false) =>
      G(`grove-${low}-${conifer}`, () =>
        foliage(({ upright, flat }) => {
          const region = conifer ? 'bough' : 'clump';
          const h = conifer ? 1.15 : 1.05;
          // Elongated along X (cx from -0.78 to +0.78) with 5 overlapping rounded crowns
          const lobes = [
            [0.0,  0.00,  0.00, 0.72, 0.06, h * 1.08], // tall center crown
            [0.7, -0.46,  0.14, 0.64, 0.02, h * 0.94], // mid-left crown
            [2.3,  0.46, -0.14, 0.64, 0.02, h * 0.92], // mid-right crown
            [1.4, -0.78, -0.10, 0.52, 0.00, h * 0.76], // tapered left tip
            [2.7,  0.78,  0.10, 0.52, 0.00, h * 0.78], // tapered right tip
          ];
          for (const [a, cx, cz, rad, y0, y1] of lobes) {
            upright(a, cx, cz, rad, y0, y1, region, y1 * 0.55);
            if (!low) upright(a + Math.PI / 2, cx, cz, rad * 0.85, y0, y1 * 0.94, region, y1 * 0.55);
          }
          // Compact interior canopy caps so overhead views stay sealed without rectangular edges
          flat(0.3, -0.32,  0.04, 0.58, h * 0.68, 'top', h * 0.55);
          flat(1.8,  0.32, -0.04, 0.58, h * 0.66, 'top', h * 0.55);
        }),
      );

    const groveFarGeo = (conifer = false) =>
      G(`grove-far-${conifer}`, () =>
        foliage(({ upright }) => {
          const region = conifer ? 'bough' : 'clump';
          const h = conifer ? 1.15 : 1.05;
          // Three overlapping rounded domes along X (no flat horizontal cards -> no rectangular artifacts)
          upright(0.25,  0.00,  0.00, 0.76, 0.04, h * 1.05, region, h * 0.52);
          upright(0.25 + Math.PI / 2, 0.00, 0.00, 0.68, 0.04, h * 1.02, region, h * 0.52);
          upright(1.30, -0.56,  0.08, 0.60, 0.02, h * 0.84, region, h * 0.44);
          upright(2.40,  0.56, -0.08, 0.60, 0.02, h * 0.82, region, h * 0.44);
        }),
      );
    const FGRID_CELL = 600;
    const FGRID_OFF = 12000;
    const FGRID_DIM = Math.ceil((FGRID_OFF * 2) / FGRID_CELL);
    /** Batches that change with the camera: each holds the trees within its range plus a margin. */
    let foliageLod = [];
    const lodAt = V(1e9, 0, 0);
    function regroupFoliage(force = false) {
      const c = camera.position;
      if (!foliageLod.length || (!force && Math.hypot(c.x - lodAt.x, c.z - lodAt.z) < 320)) return;
      lodAt.copy(c);
      for (const f of foliageLod) {
        const maxR = f.range.value + LOD_MARGIN;
        const r2 = maxR * maxR;
        const near = f.near;
        const dst = near.instanceMatrix.array;
        const dcol = near.instanceColor.array;
        const maxCap = near.instanceMatrix.count;
        let n = 0;

        const minGx = clamp(Math.floor((c.x - maxR + FGRID_OFF) / FGRID_CELL), 0, FGRID_DIM - 1);
        const maxGx = clamp(Math.floor((c.x + maxR + FGRID_OFF) / FGRID_CELL), 0, FGRID_DIM - 1);
        const minGz = clamp(Math.floor((c.z - maxR + FGRID_OFF) / FGRID_CELL), 0, FGRID_DIM - 1);
        const maxGz = clamp(Math.floor((c.z + maxR + FGRID_OFF) / FGRID_CELL), 0, FGRID_DIM - 1);

        for (let gz = minGz; gz <= maxGz; gz++) {
          for (let gx = minGx; gx <= maxGx; gx++) {
            const bucket = f.grid[gz * FGRID_DIM + gx];
            if (!bucket) continue;
            for (let b = 0; b < bucket.length; b++) {
              const i = bucket[b];
              const dx = f.mats[i * 16 + 12] - c.x;
              const dz = f.mats[i * 16 + 14] - c.z;
              if (dx * dx + dz * dz > r2) continue;
              if (n >= maxCap) break;
              dst.set(f.mats.subarray(i * 16, i * 16 + 16), n * 16);
              dcol.set(f.cols.subarray(i * 3, i * 3 + 3), n * 3);
              n++;
            }
          }
        }
        near.count = n;
        near.instanceMatrix.updateRange.count = n * 16;
        near.instanceMatrix.needsUpdate = true;
        near.instanceColor.updateRange.count = n * 3;
        near.instanceColor.needsUpdate = true;
      }
    }

    /** Keeps the foliage lit like the rest of the scene (the theatre sets the lights). */
    function lightFoliage() {
      foliageU.sunCol.value.copy(sun.color).multiplyScalar(sun.intensity);
      foliageU.skyCol.value.copy(hemi.color).multiplyScalar(hemi.intensity);
      foliageU.groundCol.value.copy(hemi.groundColor).multiplyScalar(hemi.intensity);
    }
    function clearDetails() {
      foliageLod = [];
      detailSpinners = [];
      archColliders = [];
      for (const o of detailGroup.children) {
        if (o.isInstancedMesh) o.dispose();
        else if (o.traverse) o.traverse((ch) => { if (ch.isInstancedMesh) ch.dispose(); });
      }
      detailGroup.clear();
      for (const g of ownGeos) g.dispose();
      ownGeos.length = 0;
    }

    /** Min-heap of [cost, index] pairs for A*. */
    function heap() {
      const a = [];
      return {
        get size() {
          return a.length;
        },
        push(c, i) {
          a.push([c, i]);
          let k = a.length - 1;
          while (k > 0) {
            const p = (k - 1) >> 1;
            if (a[p][0] <= a[k][0]) break;
            [a[p], a[k]] = [a[k], a[p]];
            k = p;
          }
        },
        pop() {
          const top = a[0];
          const last = a.pop();
          if (a.length) {
            a[0] = last;
            let k = 0;
            for (;;) {
              const l = k * 2 + 1;
              const r = l + 1;
              let m = k;
              if (l < a.length && a[l][0] < a[m][0]) m = l;
              if (r < a.length && a[r][0] < a[m][0]) m = r;
              if (m === k) break;
              [a[m], a[k]] = [a[k], a[m]];
              k = m;
            }
          }
          return top;
        },
      };
    }
    /** Grid cells of the cheapest road between two cells: gentle slopes, no water. Or null. */
    function roadPath(from, to) {
      const N = T_SEGS + 1;
      const cell = (T_HALF * 2) / T_SEGS;
      const dry = (k) => heights[k] >= 4;
      if (!dry(from) || !dry(to)) return null;
      const cost = new Float32Array(N * N).fill(Infinity);
      const prev = new Int32Array(N * N).fill(-1);
      const tx = to % N;
      const tz = (to / N) | 0;
      const est = (k) => Math.hypot((k % N) - tx, ((k / N) | 0) - tz) * cell;
      const open = heap();
      cost[from] = 0;
      open.push(est(from), from);
      const lo = Math.round((T_HALF - 10500) / cell); // stay inside the scenery area
      const hi = T_SEGS - lo;
      while (open.size) {
        const [f, k] = open.pop();
        if (k === to) break;
        if (f > cost[k] + est(k) + 1e-3) continue; // a stale entry
        const kx = k % N;
        const kz = (k / N) | 0;
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dz) continue;
            const nx = kx + dx;
            const nz = kz + dz;
            if (nx < lo || nz < lo || nx > hi || nz > hi) continue;
            const n = nz * N + nx;
            if (!dry(n)) continue;
            const len = dx && dz ? cell * Math.SQRT2 : cell;
            const grade = Math.abs(heights[n] - heights[k]) / len;
            if (grade > 0.3) continue;
            const c = cost[k] + len * (1 + 60 * grade * grade);
            if (c < cost[n]) {
              cost[n] = c;
              prev[n] = k;
              open.push(c + est(n), n);
            }
          }
        }
      }
      if (prev[to] < 0) return null;
      const path = [];
      for (let k = to; k >= 0; k = prev[k]) path.push(k);
      return path.reverse();
    }
    /** Land within reach of a point, as a grid index (or -1). */
    function gridIndex(x, z) {
      const cell = (T_HALF * 2) / T_SEGS;
      const i = clamp(Math.round((x + T_HALF) / cell), 0, T_SEGS);
      const j = clamp(Math.round((z + T_HALF) / cell), 0, T_SEGS);
      return j * (T_SEGS + 1) + i;
    }
    /** A ribbon of road along grid cells, smoothed, laid on the ground. Returns its samples. */
    function roadRibbon(path, pos, idx) {
      const N = T_SEGS + 1;
      const cell = (T_HALF * 2) / T_SEGS;
      let pts = path.map((k) => [-T_HALF + (k % N) * cell, -T_HALF + ((k / N) | 0) * cell]);
      for (let pass = 0; pass < 3; pass++) {
        // Chaikin corner cutting rounds off the grid's 45° turns.
        const out = [pts[0]];
        for (let i = 0; i < pts.length - 1; i++) {
          const [ax, az] = pts[i];
          const [bx, bz] = pts[i + 1];
          out.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25], [ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
        }
        out.push(pts[pts.length - 1]);
        pts = out;
      }
      // Resample every 25 m so the ribbon follows the ground's folds.
      const samples = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az] = pts[i];
        const [bx, bz] = pts[i + 1];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 25));
        for (let s = 0; s < n; s++) samples.push([lerp(ax, bx, s / n), lerp(az, bz, s / n)]);
      }
      samples.push(pts[pts.length - 1]);
      const half = 9;
      const base = pos.length / 3;
      samples.forEach(([x, z], i) => {
        const [px, pz] = samples[Math.max(0, i - 1)];
        const [nx, nz] = samples[Math.min(samples.length - 1, i + 1)];
        const len = Math.hypot(nx - px, nz - pz) || 1;
        const sx = (-(nz - pz) / len) * half;
        const sz = ((nx - px) / len) * half;
        pos.push(x + sx, groundAt(x + sx, z + sz) + 2.2, z + sz, x - sx, groundAt(x - sx, z - sz) + 2.2, z - sz);
        if (i) {
          const a = base + (i - 1) * 2;
          idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
      });
      return samples;
    }
    function villageMesh(r, x, z) {
      const style = archStyleOf(terrainSpec);
      const mats = style.walls.map((hex) => P(hex, { tex: 'building' }));
      mats.push(P(style.accent, { tex: 'building' }));
      const n = 7 + Math.floor(r() * 8);
      for (let i = 0; i < n; i++) {
        const a = r() * Math.PI * 2;
        const d = Math.sqrt(r()) * 150;
        const bx = x + Math.cos(a) * d;
        const bz = z + Math.sin(a) * d;
        const isAccent = r() < 0.14;
        const m = new THREE.Mesh(archBoxGeo(), isAccent ? mats[mats.length - 1] : mats[Math.floor(r() * style.walls.length)]);
        const w = 12 + r() * 16;
        m.scale.set(w, 7 + r() * (isAccent ? 20 : 12), w * (0.6 + r() * 0.6));
        m.rotation.y = r() * Math.PI;
        m.position.set(bx, groundAt(bx, bz) - 2, bz);
        detailGroup.add(m);
      }
    }
    /** Find the flattest runway heading (radians) around (x, z) so runways sit cleanly on terrain. */
    function bestRunwayHeading(x, z, halfLen = 460) {
      let bestA = 0;
      let bestSpread = Infinity;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI;
        const dx = Math.sin(a);
        const dz = Math.cos(a);
        let mn = Infinity;
        let mx = -Infinity;
        let wet = false;
        for (let t = -halfLen; t <= halfLen; t += 150) {
          const y = landAt(x + dx * t, z + dz * t);
          if (y < 4) { wet = true; break; }
          if (y < mn) mn = y;
          if (y > mx) mx = y;
        }
        if (wet) continue;
        const spread = mx - mn;
        if (spread < bestSpread) {
          bestSpread = spread;
          bestA = a;
        }
      }
      return { heading: bestA, spread: bestSpread };
    }
    /**
     * Forests, roads, villages and retro-futuristic landmarks (airports, power complexes, campuses
     * and districts) tailored to the biome modifier.
     */
    function buildDetails(seed, theatre, sites = []) {
      clearDetails();
      const r = rng(seed + 505);
      const low = prefs.quality === 'low';
      const N = T_SEGS + 1;
      const archStyle = archStyleOf(terrainSpec);
      // Villages and landmark complexes on gentle dry ground, well apart; roads link them together.
      const nodes = sites.map(([x, z]) => ({ x, z }));
      const extraClear = [];
      const taken = () => nodes.concat(landmarks, villages);
      const findFlatSpot = (minSep, maxSlope, maxTries = 320, maxAlt = 1100) => {
        for (let tries = 0; tries < maxTries; tries++) {
          const x = (r() * 2 - 1) * 8600;
          const z = (r() * 2 - 1) * 8600;
          const y = landAt(x, z);
          if (y < 8 || y > maxAlt) continue;
          const slope = Math.abs(landAt(x + 180, z) - y) + Math.abs(landAt(x, z + 180) - y) +
                        Math.abs(landAt(x - 180, z) - y) + Math.abs(landAt(x, z - 180) - y);
          if (slope > maxSlope * 2) continue;
          if (taken().some((n) => Math.hypot(n.x - x, n.z - z) < minSep)) continue;
          return { x, z, y };
        }
        return null;
      };
      const landmarks = [];
      const villages = [];
      const statsArch = { airports: 0, powerPlants: 0, campuses: 0, districts: 0 };

      // 1. Retro-futuristic Airport / Spaceport with runways & hexagonal pads.
      const airSpot = findFlatSpot(2400, 38, 420, 720);
      if (airSpot) {
        const { heading, spread } = bestRunwayHeading(airSpot.x, airSpot.z, 460);
        if (spread < 95) {
          const airGrp = buildAirportComplex(r, airSpot.x, airSpot.z, heading, archStyle, detailSpinners);
          detailGroup.add(airGrp);
          const ay = airGrp.position.y;
          const dx = Math.sin(heading);
          const dz = Math.cos(heading);
          const rx = dz;
          const rz = -dx;
          // Airport control tower & hangar colliders.
          addArchCol(airSpot.x + rx * 149 - dx * 168, airSpot.z + rz * 149 - dz * 168, 20, ay, ay + 82, 'the control tower');
          addArchCol(airSpot.x + rx * 135 + dx * 79, airSpot.z + rz * 135 + dz * 79, 28, ay, ay + 34, 'a hangar');
          landmarks.push({ x: airSpot.x, z: airSpot.z, rad: 460 });
          extraClear.push(
            { x: airSpot.x + dx * 420, z: airSpot.z + dz * 420, rad: 210 },
            { x: airSpot.x - dx * 420, z: airSpot.z - dz * 420, rad: 210 },
          );
          statsArch.airports += 1;
        }
      }

      // 2. Biome-appropriate Power Generation Complexes (thermal, solar, wind, fusion).
      const pCount = low ? 1 : 2;
      for (let i = 0; i < pCount; i++) {
        const spot = findFlatSpot(2200, 48, 320, 950);
        if (!spot) break;
        const pKind = archStyle.powerKinds[i % archStyle.powerKinds.length] || 'thermal';
        const pGrp = buildPowerComplex(r, spot.x, spot.z, archStyle, pKind, detailSpinners);
        detailGroup.add(pGrp);
        addArchCol(spot.x, spot.z, pKind === 'solar' ? 22 : 48, pGrp.position.y, pGrp.position.y + (pKind === 'solar' ? 132 : pKind === 'fusion' ? 88 : 74), 'a power plant');
        landmarks.push({ x: spot.x, z: spot.z, rad: 270 });
        statsArch.powerPlants += 1;
      }

      // 3. Retro-futuristic Research / University Campuses.
      const cCount = low ? 1 : 2;
      for (let i = 0; i < cCount; i++) {
        const spot = findFlatSpot(2100, 45, 320, 950);
        if (!spot) break;
        const cGrp = buildCampusComplex(r, spot.x, spot.z, archStyle, detailSpinners);
        detailGroup.add(cGrp);
        addArchCol(spot.x, spot.z, 38, cGrp.position.y, cGrp.position.y + 42, 'a campus dome');
        addArchCol(spot.x - 72, spot.z - 64, 18, cGrp.position.y, cGrp.position.y + 82, 'a campus tower');
        landmarks.push({ x: spot.x, z: spot.z, rad: 260 });
        statsArch.campuses += 1;
      }

      // 4. Diagram-style settlements: placed only on genuinely flat ground (8-point ring check).
      const pos = [];
      const idx = [];
      const lotPos = [];
      const lotIdx = [];
      const roadPts = [];
      const townCount = low ? 4 : 6;
      const tierPool = ['hamlet', 'town', 'town', 'city', 'metro'];
      const isFlatEnough = (cx, cz, rad, maxSpread) => {
        let mn = landAt(cx, cz);
        let mx = mn;
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          const hy = landAt(cx + Math.cos(a) * rad, cz + Math.sin(a) * rad);
          if (hy < 4) return false;
          if (hy < mn) mn = hy;
          if (hy > mx) mx = hy;
        }
        return mx - mn <= maxSpread;
      };
      for (let tries = 0; tries < 700 && villages.length < townCount; tries++) {
        const x = (r() * 2 - 1) * 8600;
        const z = (r() * 2 - 1) * 8600;
        const y = landAt(x, z);
        if (y < 8 || y > 850) continue;
        const tier = villages.length === 0 ? 'metro' : villages.length === 1 ? 'city' : pick(r, tierPool);
        const checkRad = tier === 'metro' ? 380 : tier === 'city' ? 280 : 180;
        const maxSpread = tier === 'metro' ? 32 : tier === 'city' ? 38 : 48;
        if (!isFlatEnough(x, z, checkRad, maxSpread)) continue;
        if (taken().some((n) => Math.hypot(n.x - x, n.z - z) < 2100)) continue;
        const info = buildSettlement(r, x, z, tier, archStyle, pos, idx, roadPts, detailSpinners, lotPos, lotIdx);
        villages.push({ x, z, rad: info.radius });
        if (tier === 'city' || tier === 'metro') statsArch.districts += 1;
      }
      if (lotPos.length) {
        const lGeo = new THREE.BufferGeometry();
        lGeo.setAttribute('position', new THREE.Float32BufferAttribute(lotPos, 3));
        lGeo.setIndex(lotIdx);
        lGeo.computeVertexNormals();
        ownGeos.push(lGeo);
        const lMesh = new THREE.Mesh(lGeo, lotMat);
        lMesh.renderOrder = 0;
        detailGroup.add(lMesh);
      }
      const all = nodes.concat(landmarks, villages);
      // Connect them cheapest-first (Kruskal), skipping pairs no road can join.
      const group = all.map((_, i) => i);
      const find = (i) => (group[i] === i ? i : (group[i] = find(group[i])));
      const pairs = [];
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) pairs.push([Math.hypot(all[i].x - all[j].x, all[i].z - all[j].z), i, j]);
      pairs.sort((a, b) => a[0] - b[0]);
      let roads = 0;
      for (const [d, i, j] of pairs) {
        if (roads >= 14 || d > 12500 || find(i) === find(j)) continue;
        const path = roadPath(gridIndex(all[i].x, all[i].z), gridIndex(all[j].x, all[j].z));
        if (!path) continue;
        group[find(i)] = find(j);
        roadPts.push(...roadRibbon(path, pos, idx));
        roads += 1;
      }
      if (pos.length) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setIndex(idx);
        geo.computeVertexNormals();
        ownGeos.push(geo);
        const mesh = new THREE.Mesh(geo, roadMat);
        mesh.renderOrder = 1;
        detailGroup.add(mesh);
      }
      // A coarse hash of road samples, so trees keep off the roads.
      const bucket = (x, z) => `${Math.floor(x / 100)},${Math.floor(z / 100)}`;
      const roadHash = new Map();
      for (const [x, z] of roadPts) {
        const k = bucket(x, z);
        if (!roadHash.has(k)) roadHash.set(k, []);
        roadHash.get(k).push(x, z);
      }
      const nearRoad = (x, z, pad = 0) => {
        for (let a = -1; a <= 1; a++) {
          for (let b = -1; b <= 1; b++) {
            const list = roadHash.get(`${Math.floor(x / 100) + a},${Math.floor(z / 100) + b}`);
            if (list) for (let k = 0; k < list.length; k += 2) if (Math.hypot(list[k] - x, list[k + 1] - z) < 24 + pad) return true;
          }
        }
        return false;
      };
      const clear = all.map((n) => ({ ...n, rad: n.rad || (villages.includes(n) ? 200 : 300) })).concat(extraClear);
      // Trees: multi-tree groves anchor dense woods, feathered out by radial tree skirts and lone outliers.
      const biome = biomeOf(terrainSpec);
      const style = biome.trees || 'mixed';
      // Slightly wider base grid spacing is offset by multi-tree grove efficiency + radial skirts
      const spacing = low ? 175 : 130;
      const cap = low ? 7500 : 18500;
      const cones = [];
      const crowns = [];
      const broadGroves = [];
      const coneGroves = [];
      const rb = rng(seed + 606);
      const bushes = [];
      const bushCap = low ? 2600 : 7500;
      const bushAt = (bx, bz) => {
        const by = heightAt(bx, bz);
        if (by > 4 && by < treeLineAt + 140) bushes.push([bx, by - 0.4, bz, 0.75 + rb() * 0.65]);
      };
      const maxTreeSteep = biome.pineEverywhere ? 0.78 : 0.62;
      // Every tree stands below the tree line and off sheer cliffs, like the forest itself.
      const treeOk = (tx, tz, ty) =>
        ty > 4 && ty < treeLineAt && (Math.abs(heightAt(tx + 40, tz) - ty) + Math.abs(heightAt(tx, tz + 40) - ty)) / 40 < maxTreeSteep;

      const isClear = (x, z, pad = 0) =>
        clear.some((c) => Math.hypot(c.x - x, c.z - z) < c.rad + pad) || nearRoad(x, z);

      // Plant the whole map, then thin evenly to the caps below, so a full map never leaves
      // bands of it bare.
      for (let gz = -10400; gz <= 10400; gz += spacing) {
        for (let gx = -10400; gx <= 10400; gx += spacing) {
          const x = gx + (r() - 0.5) * spacing * 1.45;
          const z = gz + (r() - 0.5) * spacing * 1.45;
          const y = heightAt(x, z);
          const steep = (Math.abs(heightAt(x + 40, z) - y) + Math.abs(heightAt(x, z + 40) - y)) / 40;
          const f = forestAt(x, z, y, steep);

          if (f <= 0 || r() > f) {
            // Scatter lone sentinel trees and scrub in open fields to break up empty grass
            if (y > 4 && y < 1100 && steep < 0.65 && !isClear(x, z, 20)) {
              if (rb() < (f > 0 ? 0.42 : 0.045)) bushAt(x, z);
              if (rb() < 0.018 && y < treeLineAt && steep < maxTreeSteep) {
                const cone = style === 'cones' || (style !== 'crowns' && (y > 260 || r() < 0.3));
                (cone ? cones : crowns).push([x, y - 1, z, 0.75 + r() * 0.35]);
              }
            }
            continue;
          }
          if (isClear(x, z)) continue;

          const isCone = style === 'cones' || (style !== 'crowns' && (y > 260 || r() < 0.3));
          // Core groves form at f > 0.76, surrounded by a feathered radial skirt of 5-7 trees.
          // The road check covers the grove's whole canopy: its tips reach 1.3 widths from its centre.
          const gScale = 0.95 + r() * 0.45;
          const xStretch = 0.85 + r() * 0.32;
          const groveReach = (isCone ? 25 : 35) * 1.3 * gScale * Math.max(1, xStretch);
          if (f > 0.76 && r() < 0.62 && steep < 0.28 && !isClear(x, z, 85) && !nearRoad(x, z, groveReach)) {
            (isCone ? coneGroves : broadGroves).push([x, y - 2.2, z, gScale, xStretch]);

            const skirtCount = low ? 3 : 5 + Math.floor(r() * 3);
            for (let t = 0; t < skirtCount; t++) {
              const ang = (t / skirtCount) * Math.PI * 2 + (r() - 0.5) * 0.8;
              const dist = 48 + r() * 95; // Bridges the gap between grove edge (~35m) and neighboring cells
              const tx = x + Math.cos(ang) * dist;
              const tz = z + Math.sin(ang) * dist;
              const ty = heightAt(tx, tz);
              if (treeOk(tx, tz, ty) && !isClear(tx, tz)) {
                const falloff = 1.05 - ((dist - 48) / 95) * 0.35; // Larger near grove, smaller outward
                const cone = style === 'cones' || (style !== 'crowns' && (ty > 260 || r() < 0.3));
                (cone ? cones : crowns).push([tx, ty - 1, tz, falloff * (0.85 + r() * 0.3)]);
              }
            }
            if (rb() < 0.45) bushAt(x + (rb() - 0.5) * 110, z + (rb() - 0.5) * 110);
            continue;
          }

          // Medium-density woodland & feathered borders: organic clumps of 2-4 trees
          const edgeCount = f > 0.45 ? (2 + Math.floor(r() * 3)) : (1 + Math.floor(r() * 2));
          for (let k = edgeCount; k > 0; k--) {
            const ang = r() * Math.PI * 2;
            const dist = Math.sqrt(r()) * 68;
            const tx = x + Math.cos(ang) * dist;
            const tz = z + Math.sin(ang) * dist;
            const ty = heightAt(tx, tz);
            if (!treeOk(tx, tz, ty) || isClear(tx, tz)) continue;
            const cone = style === 'cones' || (style !== 'crowns' && (ty > 260 || r() < 0.3));
            const edgeScale = (0.72 + 0.38 * clamp((f - 0.1) / 0.5, 0, 1)) * (0.85 + r() * 0.4);
            (cone ? cones : crowns).push([tx, ty - 1, tz, edgeScale]);
          }
          if (rb() < 0.32) bushAt(x + (rb() - 0.5) * 75, z + (rb() - 0.5) * 75);
        }
      }

      // Thin evenly to the caps (a grove counts as four trees), with dice of their own.
      const rt = rng(seed + 808);
      const thin = (list, keep) => {
        if (keep >= 1) return;
        let j = 0;
        for (let i = 0; i < list.length; i++) if (rt() < keep) list[j++] = list[i];
        list.length = j;
      };
      const keepTrees = cap / Math.max(1, cones.length + crowns.length + (broadGroves.length + coneGroves.length) * 4);
      for (const list of [cones, crowns, broadGroves, coneGroves]) thin(list, keepTrees);
      thin(bushes, bushCap / Math.max(1, bushes.length));

      const base = new THREE.Color(biome.tree || theatre.tree);
      const mixCols = (biome.treeCols || []).map((c) => new THREE.Color(c));
      treeLod.value = low ? 950 : 1650;
      bushLod.value = low ? 750 : 1450;

      const plant = (list, nearGeo, farGeo, wx, hgt, kind, range, wz = wx) => {
        if (!list.length) return;
        const mats = new Float32Array(list.length * 16);
        const cols = new Float32Array(list.length * 3);
        const grid = Array.from({ length: FGRID_DIM * FGRID_DIM }, () => null);
        const m = new THREE.Matrix4();
        const q = new THREE.Quaternion();
        const s = V();
        const c = new THREE.Color();

        list.forEach(([x, y, z, k, xMul = 1], i) => {
          q.setFromAxisAngle(UP, (x * 0.37 + z * 0.11) % 6.28);
          s.set(wx * k * xMul, hgt * k, wz * k);
          m.compose(tmpV.set(x, y, z), q, s);
          m.toArray(mats, i * 16);
          const hash = (((x * 13.7 + z * 7.3) % 1) + 1) % 1;
          const col = mixCols.length ? mixCols[Math.floor(hash * 997) % mixCols.length] : base;
          c.copy(col).multiplyScalar(0.8 + hash * 0.4).toArray(cols, i * 3);

          // Index into spatial grid for fast near-LOD updates
          const gx = clamp(Math.floor((x + FGRID_OFF) / FGRID_CELL), 0, FGRID_DIM - 1);
          const gz = clamp(Math.floor((z + FGRID_OFF) / FGRID_CELL), 0, FGRID_DIM - 1);
          const cellIdx = gz * FGRID_DIM + gx;
          if (!grid[cellIdx]) grid[cellIdx] = [];
          grid[cellIdx].push(i);
        });

        const batch = (geo, mat, n, which, dynamic) => {
          const mesh = new THREE.InstancedMesh(geo, mat, n);
          if (dynamic) {
            mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
          } else {
            mesh.instanceColor = new THREE.InstancedBufferAttribute(cols, 3);
          }
          mesh.frustumCulled = false;
          mesh.userData.foliage = `${kind}-${which}`;
          detailGroup.add(mesh);
          return mesh;
        };

        if (farGeo) {
          const far = batch(farGeo, foliageFar, list.length, 'far', false);
          far.instanceMatrix.array.set(mats);
        }

        // Pre-allocate only enough near-LOD slots for the local camera radius (saves ~75% VRAM & upload bandwidth)
        const maxNear = Math.min(list.length, kind === 'bush' ? 1800 : 2800);
        const near = batch(nearGeo, kind === 'bush' ? bushNear : foliageNear, maxNear, 'near', true);
        near.count = 0;
        foliageLod.push({ near, mats, cols, grid, count: list.length, range });
      };

      plant(broadGroves, groveGeo(low, false), groveFarGeo(false), 35, 30, 'grove-broad', treeLod, 28);
      plant(coneGroves, groveGeo(low, true), groveFarGeo(true), 25, 20, 'grove-cone', treeLod, 26);



      plant(cones, coniferGeo(low), coniferFarGeo, 6, 24, 'conifer', treeLod);

      const crownBuckets = Array.from({ length: BROADLEAF_VARIANTS }, () => []);
      for (let i = 0; i < crowns.length; i++) {
        crownBuckets[Math.floor(r() * BROADLEAF_VARIANTS)].push(crowns[i]);
      }
      for (let v = 0; v < BROADLEAF_VARIANTS; v++) {
        plant(crownBuckets[v], broadleafGeo(low, v), broadleafFarGeo, 11.5, 11.5, 'broadleaf', treeLod);
      }

      plant(bushes, bushGeo, null, 2.8, 2.4, 'bush', bushLod);


      lodAt.set(1e9, 0, 0); // the next frame picks the near trees round the camera
      if (DEBUG) debugRoadPts = roadPts;
      return { villages: villages.length, roads, trees: cones.length + crowns.length, bushes: bushes.length, roadLength: roadPts.length * 25, ...statsArch };
    }

    // ================================================================ effects
    // Round particles in three pools: additive (fire, flashes), blended (smoke trails, vapour)
    // and stippled (gun and launch smoke, spray and dust: solid with screen-door holes, like the
    // clouds). Sizes are in metres; the shader scales them with distance and fades them into the fog.
    function particlePool(capacity, kind) {
      const additive = kind === 'fire';
      const stippled = kind === 'stipple';
      const F = 15; // x y z vx vy vz life max s0 s1 r g b a drag
      const data = new Float32Array(capacity * F);
      let count = 0;
      const pos = new Float32Array(capacity * 3);
      const col = new Float32Array(capacity * 4);
      const size = new Float32Array(capacity);
      const geo = keep(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('acolor', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('asize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
      const uniforms = { scale: { value: 600 }, fogColor: { value: scene.fog.color }, fogNear: { value: 2500 }, fogFar: { value: 11000 } };
      const mat = keep(
        new THREE.ShaderMaterial({
          uniforms,
          transparent: !stippled,
          depthWrite: stippled,
          blending: additive ? THREE.AdditiveBlending : stippled ? THREE.NoBlending : THREE.NormalBlending,
          vertexShader: `attribute vec4 acolor; attribute float asize; uniform float scale; uniform float fogNear; uniform float fogFar;
            varying vec4 vColor; varying float vFog;
            void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
              gl_PointSize = clamp(asize * scale / max(1.0, -mv.z), 1.0, 256.0); vColor = acolor; vFog = smoothstep(fogNear, fogFar, -mv.z);
              // Thin out anything right in front of the lens, so smoke and sparks the jet leaves
              // behind don't sweep past the chase camera as huge discs.
              vColor.a *= smoothstep(asize * 0.6, asize * 0.6 + 22.0, -mv.z); }`,
          // Hard-edged discs in flat bands, not soft gradients: fire has a white-hot core and two
          // dimmer rings; smoke is a cel-shaded puff, lit on its upper left with a darker rim.
          fragmentShader: `uniform vec3 fogColor; varying vec4 vColor; varying float vFog; ${STIPPLE}
            void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c) * 2.0; if (d > 1.0) discard;
              ${
                stippled
                  ? `STIPPLE_CUT(vColor.a * (1.0 - smoothstep(0.55, 1.0, d)))
              float lit = 1.0 - step(0.55, length(c + vec2(0.14, 0.16)) * 2.0);
              gl_FragColor = vec4(mix(vColor.rgb * (0.9 + 0.2 * lit), fogColor, vFog), 1.0);`
                  : additive
                  ? `float a = d < 0.4 ? 0.85 : (d < 0.7 ? 0.45 : 0.14);
              vec3 col = d < 0.4 ? mix(vColor.rgb, vec3(1.0), 0.6) : vColor.rgb;
              gl_FragColor = vec4(col, vColor.a * a * (1.0 - vFog));`
                  : `float rim = step(0.78, d);
              float lit = 1.0 - step(0.55, length(c + vec2(0.14, 0.16)) * 2.0);
              vec3 col = vColor.rgb * (1.0 + 0.2 * lit - 0.2 * rim);
              gl_FragColor = vec4(mix(col, fogColor, vFog), vColor.a * (0.5 - 0.2 * rim));`
              } }`,
        }),
      );
      const points = new THREE.Points(geo, mat);
      points.frustumCulled = false;
      points.renderOrder = additive ? 3 : stippled ? 0 : 2;
      scene.add(points);
      return {
        uniforms,
        clear() {
          count = 0;
        },
        get count() {
          return count;
        },
        /** life s, sizes s0 → s1 m, colour rgba, drag per second. */
        add(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a, drag = 0) {
          if (count >= capacity) return;
          const o = count * F;
          data[o] = x;
          data[o + 1] = y;
          data[o + 2] = z;
          data[o + 3] = vx;
          data[o + 4] = vy;
          data[o + 5] = vz;
          data[o + 6] = 0;
          data[o + 7] = life;
          data[o + 8] = s0;
          data[o + 9] = s1;
          data[o + 10] = r;
          data[o + 11] = g;
          data[o + 12] = b;
          data[o + 13] = a;
          data[o + 14] = drag;
          count += 1;
        },
        update(dt) {
          let i = 0;
          while (i < count) {
            const o = i * F;
            data[o + 6] += dt;
            if (data[o + 6] >= data[o + 7]) {
              count -= 1;
              data.copyWithin(o, count * F, count * F + F);
              continue;
            }
            const k = Math.max(0, 1 - data[o + 14] * dt);
            data[o + 3] *= k;
            data[o + 4] *= k;
            data[o + 5] *= k;
            data[o] += data[o + 3] * dt;
            data[o + 1] += data[o + 4] * dt;
            data[o + 2] += data[o + 5] * dt;
            i += 1;
          }
        },
        upload() {
          for (let i = 0; i < count; i++) {
            const o = i * F;
            const t = data[o + 6] / data[o + 7];
            pos[i * 3] = data[o];
            pos[i * 3 + 1] = data[o + 1];
            pos[i * 3 + 2] = data[o + 2];
            size[i] = data[o + 8] + (data[o + 9] - data[o + 8]) * t;
            col[i * 4] = data[o + 10];
            col[i * 4 + 1] = data[o + 11];
            col[i * 4 + 2] = data[o + 12];
            col[i * 4 + 3] = data[o + 13] * (1 - t) * (additive || stippled ? 1 : Math.min(1, t * 6));
          }
          geo.setDrawRange(0, count);
          geo.attributes.position.needsUpdate = true;
          geo.attributes.acolor.needsUpdate = true;
          geo.attributes.asize.needsUpdate = true;
        },
      };
    }
    const fire = particlePool(3000, 'fire');
    const smoke = particlePool(5000, 'smoke');
    const haze = particlePool(2500, 'stipple');
    /** Stippled puffs of smoke: n of them at a point, moving with v plus a random spread. */
    function puff(p, v, n, spread, s0, s1, life, tone, drag = 1.5) {
      for (let i = 0; i < n; i++) {
        const k = 0.75 + Math.random() * 0.5;
        haze.add(p.x, p.y, p.z, v.x + (Math.random() - 0.5) * spread, v.y + (Math.random() - 0.5) * spread, v.z + (Math.random() - 0.5) * spread, life * k, s0, s1 * k, tone, tone, tone * 1.03, 0.85, drag);
      }
    }

    function explosion(p, scale = 1, vel = null) {
      const vx = vel ? vel.x * 0.3 : 0;
      const vy = vel ? vel.y * 0.3 : 0;
      const vz = vel ? vel.z * 0.3 : 0;
      fire.add(p.x, p.y, p.z, vx, vy, vz, 0.35, 30 * scale, 90 * scale, 1, 0.95, 0.8, 1);
      if (scale >= 0.8) shock.add(p, 40 * scale, 0.35 + 0.15 * Math.min(2, scale));
      shakeFrom(p, scale);
      for (let i = 0; i < 18 * Math.min(2, scale); i++) {
        const a = Math.random() * Math.PI * 2;
        const b = Math.random() * 2 - 1;
        const s = (40 + Math.random() * 120) * scale;
        const c = Math.sqrt(1 - b * b);
        fire.add(p.x, p.y, p.z, vx + Math.cos(a) * c * s, vy + b * s, vz + Math.sin(a) * c * s, 0.5 + Math.random() * 0.5, 14 * scale, 30 * scale, 1, 0.55 + Math.random() * 0.3, 0.15, 1, 2.5);
        smoke.add(p.x, p.y, p.z, vx + Math.cos(a) * c * s * 0.5, vy + b * s * 0.5 + 10, vz + Math.sin(a) * c * s * 0.5, 2.5 + Math.random() * 2, 18 * scale, 70 * scale, 0.18, 0.17, 0.16, 0.75, 1.2);
      }
    }

    // Shock rings: a flat, low-poly ring that faces the camera, bursts outwards and fades.
    const shock = (() => {
      const geo = keep(new THREE.RingGeometry(0.8, 1, 20));
      const list = [];
      for (let i = 0; i < 12; i++) {
        const m = new THREE.Mesh(geo, keep(new THREE.MeshBasicMaterial({ color: 0xfff0d0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })));
        m.visible = false;
        m.renderOrder = 3;
        m.frustumCulled = false;
        scene.add(m);
        list.push({ m, t: 0, life: 1, r: 1 });
      }
      return {
        add(p, radius, life = 0.5) {
          const ring = list.find((q) => !q.m.visible) || list.reduce((a, b) => (a.t / a.life > b.t / b.life ? a : b));
          ring.m.position.copy(p);
          ring.t = 0;
          ring.life = life;
          ring.r = radius;
          ring.m.visible = true;
        },
        update(dt) {
          for (const q of list) if (q.m.visible && (q.t += dt) >= q.life) q.m.visible = false;
        },
        draw() {
          for (const q of list) {
            if (!q.m.visible) continue;
            const k = q.t / q.life;
            q.m.scale.setScalar(q.r * (0.12 + 0.88 * (1 - (1 - k) * (1 - k))));
            q.m.material.opacity = 0.5 * (1 - k);
            q.m.quaternion.copy(camera.quaternion);
          }
        },
        clear() {
          for (const q of list) q.m.visible = false;
        },
        get count() {
          return list.filter((q) => q.m.visible).length;
        },
      };
    })();
    function flak(p) {
      fire.add(p.x, p.y, p.z, 0, 0, 0, 0.18, 10, 28, 1, 0.8, 0.5, 1);
      shakeFrom(p, 0.5);
      for (let i = 0; i < 4; i++) smoke.add(p.x + (Math.random() - 0.5) * 12, p.y + (Math.random() - 0.5) * 12, p.z + (Math.random() - 0.5) * 12, 0, 2, 0, 2.2, 14, 34, 0.12, 0.12, 0.12, 0.85, 0.5);
    }
    function splash(p, scale = 1) {
      shakeFrom(p, 0.3 * scale);
      for (let i = 0; i < 14; i++) smoke.add(p.x + (Math.random() - 0.5) * 20 * scale, 2, p.z + (Math.random() - 0.5) * 20 * scale, (Math.random() - 0.5) * 30, 40 + Math.random() * 60 * scale, (Math.random() - 0.5) * 30, 1.6, 10 * scale, 40 * scale, 0.9, 0.95, 1, 0.8, 0.8);
    }

    // ---------------------------------------------------------------- tracers
    const TRACERS = 900;
    const tracerPos = new Float32Array(TRACERS * 6);
    const tracerCol = new Float32Array(TRACERS * 6);
    const tracerGeo = keep(new THREE.BufferGeometry());
    tracerGeo.setAttribute('position', new THREE.BufferAttribute(tracerPos, 3).setUsage(THREE.DynamicDrawUsage));
    tracerGeo.setAttribute('color', new THREE.BufferAttribute(tracerCol, 3).setUsage(THREE.DynamicDrawUsage));
    const tracerLines = new THREE.LineSegments(tracerGeo, keep(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, fog: true })));
    tracerLines.frustumCulled = false;
    scene.add(tracerLines);

    // ================================================================ sound
    // A few synthesised effects, off by default (offices). Nothing is loaded from disk.
    const audio = {
      ctx: null,
      master: null,
      engine: null,
      start() {
        if (this.ctx || prefs.sound !== 'on') return;
        try {
          const ctx = new (window.AudioContext || window.webkitAudioContext)();
          const master = ctx.createGain();
          master.gain.value = 0.16;
          master.connect(ctx.destination);
          const len = ctx.sampleRate * 2;
          const buf = ctx.createBuffer(1, len, ctx.sampleRate);
          const d = buf.getChannelData(0);
          for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.loop = true;
          const filter = ctx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.value = 400;
          const gain = ctx.createGain();
          gain.gain.value = 0;
          src.connect(filter).connect(gain).connect(master);
          src.start();
          Object.assign(this, { ctx, master, noise: buf, engine: { filter, gain } });
        } catch {
          this.ctx = null;
        }
      },
      stop() {
        if (!this.ctx) return;
        this.ctx.close();
        this.ctx = null;
      },
      setEngine(level, boost) {
        if (!this.ctx) return;
        const t = this.ctx.currentTime;
        this.engine.gain.gain.setTargetAtTime(level * (boost ? 0.9 : 0.55), t, 0.1);
        this.engine.filter.frequency.setTargetAtTime(boost ? 1400 : 550, t, 0.2);
      },
      noiseBurst(dur, freq, vol, type = 'lowpass', sweepTo = null) {
        if (!this.ctx) return;
        const ctx = this.ctx;
        const t = ctx.currentTime;
        const src = ctx.createBufferSource();
        src.buffer = this.noise;
        const f = ctx.createBiquadFilter();
        f.type = type;
        f.frequency.setValueAtTime(freq, t);
        if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
        const g = ctx.createGain();
        g.gain.setValueAtTime(vol, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        src.connect(f).connect(g).connect(this.master);
        src.start(t, Math.random());
        src.stop(t + dur + 0.05);
      },
      beep(freq, dur, vol = 0.3, type = 'square') {
        if (!this.ctx) return;
        const ctx = this.ctx;
        const t = ctx.currentTime;
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = freq;
        const g = ctx.createGain();
        g.gain.setValueAtTime(vol, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        o.connect(g).connect(this.master);
        o.start(t);
        o.stop(t + dur + 0.02);
      },
      play(name) {
        if (!this.ctx) return;
        if (name === 'gun') this.noiseBurst(0.06, 2200, 0.25, 'bandpass');
        else if (name === 'missile') this.noiseBurst(0.7, 3000, 0.45, 'lowpass', 300);
        else if (name === 'boom') this.noiseBurst(1.1, 900, 0.9, 'lowpass', 60);
        else if (name === 'hit') this.noiseBurst(0.12, 1500, 0.5, 'bandpass');
        else if (name === 'lock') this.beep(1320, 0.05, 0.12);
        else if (name === 'locking') this.beep(880, 0.03, 0.08);
        else if (name === 'alert') this.beep(1050, 0.08, 0.16, 'sawtooth');
        else if (name === 'flare') this.noiseBurst(0.3, 4000, 0.3, 'highpass');
      },
    };

    // ================================================================ entities
    let units = []; // aircraft, ground units, ships and boss parts
    let missiles = [];
    const beams = []; // railgun shots, fading
    let bullets = [];
    let bombs = [];
    let flares = [];
    let player = null;
    let stats = null; // derived from the airframe and mods for this sortie
    let simTime = 0;
    let nextId = 1;
    // The sim's dice. Effects and sound use Math.random; anything that changes how a fight goes
    // uses this, so the debug hook can seed it and a test sortie plays out the same every time.
    let rand = Math.random;
    const entityGroup = new THREE.Group();
    scene.add(entityGroup);

    const tmpV = V();
    const tmpV2 = V();
    const tmpV3 = V();
    const tmpQ = new THREE.Quaternion();
    const tmpM = new THREE.Matrix4();
    const LOCAL_RIGHT = V(-1, 0, 0);
    const LOCAL_FWD = V(0, 0, 1);
    const LOCAL_UP = V(0, 1, 0);

    /** Point an aircraft along fwd with up as its roof (both unit vectors). */
    function setBasis(u) {
      tmpV.crossVectors(u.up, u.fwd).normalize();
      u.up.crossVectors(u.fwd, tmpV).normalize();
      tmpM.makeBasis(tmpV, u.up, u.fwd);
      u.quat.setFromRotationMatrix(tmpM);
    }
    function syncAxes(u) {
      u.fwd.copy(LOCAL_FWD).applyQuaternion(u.quat);
      u.up.copy(LOCAL_UP).applyQuaternion(u.quat);
    }

    function addUnit(u) {
      u.id = nextId++;
      u.alive = true;
      u.lastHit = -99;
      units.push(u);
      if (u.mesh) entityGroup.add(u.mesh);
      return u;
    }

    function spawnAir(type, team, pos, dir, opts = {}) {
      const t = AIR[type];
      const isPlayer = !!opts.player;
      const af = isPlayer ? AIRFRAMES[run.airframe] : null;
      // Enemies borrow shapes: Kites are light fighters, Talons heavy ones, aces dogfighters.
      const style = isPlayer ? run.airframe : type === 'talon' ? 'anvil' : type === 'ace' ? 'shrike' : type === 'drone' ? 'drone' : type === 'wing' ? wingShape() : 'wren';
      const mark = team === 'red' ? 'combine' : run ? run.faction : 'lyrae';
      const mesh = t.bomber ? bomberMesh(t.color, t.accent) : fighterMesh(af ? af.color : t.color, af ? af.accent : opts.accent || t.accent, style, mark);
      mesh.scale.setScalar(t.scale);
      const u = {
        kind: 'air',
        type,
        team,
        name: opts.name || t.name,
        pos: pos.clone(),
        fwd: dir.clone().normalize(),
        path: dir.clone().normalize(), // the flight path (only the player's differs from fwd)
        up: UP.clone(),
        quat: new THREE.Quaternion(),
        vel: V(),
        speed: (opts.speed || t.speed) * (af ? af.speed : 1),
        cruise: (opts.speed || t.speed) * (af ? af.speed : 1),
        hp: opts.hp || t.hp,
        maxHp: opts.hp || t.hp,
        radius: t.bomber ? 22 * (t.scale / 2.3) : 10 * t.scale,
        turn: t.turn,
        bounty: opts.bounty ?? t.bounty ?? 0,
        skill: opts.skill ?? 0.5,
        flares: opts.flares ?? t.flares ?? 0,
        isTarget: !!opts.isTarget,
        mesh,
        ai: { state: opts.route ? 'route' : 'engage', t: 0, target: null, retarget: 0, missileCd: team === 'red' ? FOE.firstShot + rand() * 6 : 3 + rand() * 5, gunCd: 0, lock: 0, route: opts.route || null, home: pos.clone() },
        pitchRate: 0,
        rollRate: 0,
        trail: 0,
      };
      if (u.fwd.y > 0.99 || u.fwd.y < -0.99) u.up.set(0, 0, 1);
      setBasis(u);
      u.vel.copy(u.fwd).multiplyScalar(u.speed);
      mesh.position.copy(u.pos);
      mesh.quaternion.copy(u.quat);
      return addUnit(u);
    }

    function spawnGround(type, x, z, opts = {}) {
      const t = GROUND[type];
      const mesh = groundMesh(type);
      const y = t.ship ? 0 : groundAt(x, z);
      const heading = opts.heading ?? rand() * Math.PI * 2;
      mesh.position.set(x, y, z);
      mesh.rotation.y = heading;
      const u = {
        kind: 'ground',
        type,
        team: 'red',
        name: t.name,
        pos: V(x, y + (t.ship ? 8 : 6), z),
        vel: V(),
        fwd: V(Math.sin(heading), 0, Math.cos(heading)),
        hp: t.hp,
        maxHp: t.hp,
        radius: t.radius,
        bounty: t.bounty,
        isTarget: !!opts.isTarget,
        skill: opts.skill ?? 0.5,
        ship: !!t.ship,
        shipSpeed: opts.speed || 0,
        mesh,
        cd: 6 + rand() * 5,
        aaCd: 1 + rand(),
      };
      return addUnit(u);
    }

    /** A boss part: a target attached to its parent's frame. */
    function spawnPart(parent, type, offset, opts) {
      const mesh = opts.mesh;
      mesh.position.copy(offset);
      parent.mesh.add(mesh);
      const u = {
        kind: 'part',
        type,
        team: 'red',
        name: opts.name,
        parent,
        offset: offset.clone(),
        pos: V(),
        vel: V(),
        hp: opts.hp,
        maxHp: opts.hp,
        radius: opts.radius,
        bounty: opts.bounty || 0,
        isTarget: !!opts.isTarget,
        skill: opts.skill ?? 0.7,
        shielded: opts.shielded || null,
        mesh,
        cd: 2 + rand() * 4,
        aaCd: rand(),
      };
      updatePart(u);
      return addUnit(u);
    }
    function updatePart(u) {
      u.pos.copy(u.offset).applyQuaternion(u.parent.mesh.quaternion).multiplyScalar(u.parent.mesh.scale.x).add(u.parent.mesh.position);
      u.vel.copy(u.parent.vel);
    }

    function removeUnit(u) {
      u.alive = false;
      u.gone = true;
      if (u.mesh && u.mesh.parent === entityGroup) entityGroup.remove(u.mesh);
    }

    function clearWorld() {
      for (const u of units) if (u.mesh && u.mesh.parent) u.mesh.parent.remove(u.mesh);
      for (const m of missiles) if (m.mesh) entityGroup.remove(m.mesh);
      for (const b of bombs) if (b.mesh) entityGroup.remove(b.mesh);
      units = [];
      missiles = [];
      bullets = [];
      bombs = [];
      flares = [];
      beams.length = 0;
      player = null;
      nextId = 1; // ids only need to be unique within a sortie; this keeps a seeded sortie repeatable
      fire.clear();
      smoke.clear();
      haze.clear();
      shock.clear();
      entityGroup.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
      entityGroup.clear();
    }

    const airEnemiesOf = (team) => units.filter((u) => u.alive && u.team !== team && u.kind === 'air' && !u.dying);

    // ================================================================ messages
    function say(text, color = '#e8f2fa', time = 2.6) {
      if (!sortie) return;
      sortie.msgs.push({ text, color, t: time, max: time });
      if (sortie.msgs.length > 5) sortie.msgs.shift();
    }
    function radio(who, text) {
      if (!sortie) return;
      sortie.radio = { who, text, t: 4 };
    }

    // ================================================================ damage
    // Damage by section, for the HUD's airframe outline. Each hit lands on the section facing
    // it. The sections share out the hull's damage, so repairs clear them in proportion.
    // cap: the share of the full hull a section takes before it shows red.
    const ZONES = { nose: 0.3, lwing: 0.35, rwing: 0.35, body: 0.5, tail: 0.35 };
    const zoneV = V();
    const zoneQ = new THREE.Quaternion();
    function zoneOf(u, at) {
      const ids = Object.keys(ZONES);
      if (!at) return ids[Math.floor(Math.random() * ids.length)];
      const v = zoneV.set(at.x - u.pos.x, at.y - u.pos.y, at.z - u.pos.z).applyQuaternion(zoneQ.copy(u.quat).invert()); // x left, z ahead
      if (Math.abs(v.x) > Math.abs(v.z) * 0.9) return v.x > 0 ? 'lwing' : 'rwing';
      if (v.z > 0) return v.z > Math.abs(v.x) * 2.5 ? 'nose' : 'body';
      return 'tail';
    }
    /** Spread a hull's damage over the sections in proportion to what each can take. */
    function freshZones(lost) {
      const total = Object.values(ZONES).reduce((a, b) => a + b, 0);
      const zones = {};
      for (const [id, cap] of Object.entries(ZONES)) zones[id] = (lost * cap) / total;
      return zones;
    }
    /** Keep the sections adding up to the hull's damage after repairs. */
    function syncZones(p) {
      const lost = Math.max(0, stats.maxHp - p.hp);
      const sum = Object.values(p.zones).reduce((a, b) => a + b, 0);
      if (sum > lost + 0.01) for (const id in p.zones) p.zones[id] *= sum > 0 ? lost / sum : 0;
    }

    function damage(u, amount, src, how = 'other', at = null) {
      if (!u.alive || u.dying) return;
      if (u.shielded && u.shielded()) {
        if (src === player && simTime - (u.shieldMsg || -9) > 2) {
          u.shieldMsg = simTime;
          say('No effect: destroy the missile launchers first', '#ffd166');
        }
        return;
      }
      u.hp -= amount;
      u.lastHit = simTime;
      if (u === player) {
        const z = zoneOf(u, at || (src && src.pos));
        u.zones[z] += amount;
        u.zoneT[z] = simTime;
        sortie.damageTaken += amount;
        const by = how === 'gun' && src && src.kind ? `gun:${src.kind}` : how; // fighter guns or flak
        sortie.taken[by] = (sortie.taken[by] || 0) + amount;
        sortie.flash = Math.min(1, sortie.flash + amount / 40);
        shake(amount / 45);
        audio.play('hit');
        if (u.hp <= 0) {
          u.hp = 0;
          playerDown('Shot down');
        }
        return;
      }
      if (src === player && simTime - (u.hitMsg || -9) > 0.6) {
        u.hitMsg = simTime;
        if (u.hp > 0) say('Hit', '#ffd166', 1);
      }
      if (u.hp <= 0) destroy(u, src);
    }

    function destroy(u, src) {
      u.alive = false;
      u.hp = 0;
      const big = u.kind === 'part' ? 1.4 : u.kind === 'ground' ? (u.ship ? 2.2 : 1.6) : u.type === 'whale' || u.type === 'courier' ? 2 : 1.2;
      explosion(u.pos, big, u.vel);
      audio.play('boom');
      if (u.kind === 'air' && u !== player) {
        u.dying = 2.4; // spins down trailing fire, then explodes on the ground
        u.ai.state = 'dead';
      } else if (u.kind === 'ground') {
        u.wreck = 6;
        u.mesh.traverse((o) => {
          if (o.isMesh) o.material = dark;
        });
        if (u.ship) u.sinking = true;
      } else if (u.kind === 'part') {
        u.mesh.visible = false;
      }
      const byPlayer = src === player;
      const byAlly = src && src !== player && src.team === 'blue';
      if (u.team === 'red' && (byPlayer || byAlly)) {
        const pay = Math.round((u.bounty || 0) * stats.credits * (byPlayer ? 1 : 0.5));
        sortie.earned += pay;
        sortie.bounties += pay;
        if (byPlayer) {
          sortie.kills += 1;
          say(`${u.name} destroyed${pay ? `  +${fmt(pay)}` : ''}`, '#7cf0a8');
        } else {
          say(`${src.name} got the ${u.name}${pay ? `  +${fmt(pay)}` : ''}`, '#9ad7ff');
          if (rand() < 0.5) radio(src.name, pick(Math.random, ['Splash one.', 'Got him!', 'Target down.', 'That one’s mine.']));
        }
      }
      if (u.team === 'blue' && u !== player) {
        say(`${u.name} is down`, '#ff6b6b', 3.5);
        if (u.type === 'wing') radio(u.name, 'I’m hit! Ejecting!');
      }
      if (sortie.onDestroyed) sortie.onDestroyed(u, src);
    }

    function playerDown(reason) {
      if (!player || player.dying) return;
      player.alive = false;
      player.dying = 2.6;
      sortie.downReason = reason;
      shake(1);
      explosion(player.pos, 1.4, player.vel);
      audio.play('boom');
    }

    // ================================================================ flight
    /** Turn an aircraft towards a direction at a limited rate, banking into the turn. */
    const turnV = V();
    function steer(u, desired, rate, dt) {
      const f = u.fwd;
      if (f.dot(desired) < -0.1 && Math.abs(f.y) < 0.6) {
        // A reversal: make it a climbing turn to one side. The shortest arc would pitch
        // straight through the nose-down direction and fly a diving plane into the ground.
        turnV.set(f.z, 0, -f.x);
        if (turnV.lengthSq() < 1e-6) turnV.set(1, 0, 0);
        turnV.normalize();
        if (turnV.dot(desired) < 0) turnV.negate();
        // Climb through it, unless the target is well below or we're near the ceiling: a plane
        // above its target used to climb in circles for ever, since a target below and behind
        // kept calling for another reversal. (avoidGround has already lifted desired if low.)
        turnV.y += desired.y < -0.3 || u.pos.y > CEILING - 600 ? -0.3 : 0.3;
        desired = turnV.normalize();
      }
      const dot = clamp(f.dot(desired), -1, 1);
      const ang = Math.acos(dot);
      if (ang > 1e-4) {
        tmpV2.crossVectors(f, desired);
        if (tmpV2.lengthSq() < 1e-8) tmpV2.copy(u.up);
        tmpV2.normalize();
        f.applyAxisAngle(tmpV2, Math.min(ang, rate * dt)).normalize();
      }
      // Bank: lean the roof towards the side we're turning to.
      tmpV3.copy(desired).addScaledVector(f, -f.dot(desired));
      const lat = tmpV3.length();
      tmpV2.copy(UP);
      if (lat > 1e-4) tmpV2.addScaledVector(tmpV3, Math.min(2.2, (ang / 0.5) * 2.2) / lat);
      tmpV2.addScaledVector(f, -f.dot(tmpV2));
      if (tmpV2.lengthSq() < 1e-6) tmpV2.copy(u.up);
      tmpV2.normalize();
      u.up.lerp(tmpV2, 1 - Math.exp(-5 * dt));
      u.up.addScaledVector(f, -f.dot(u.up)).normalize();
      setBasis(u);
    }

    const keysDown = (...codes) => keys.isDown(...codes);
    const mouse = { gun: false, dx: 0, dy: 0, lockSortie: null };
    // Mouse aim: with the pointer captured, the mouse swings an aim point around the jet and the
    // camera looks along it. The flight assist rolls the jet towards the aim point and pulls
    // its nose onto it. AIM_SENS is radians of aim per pixel of mouse movement.
    const AIM_SENS = { low: 0.0012, med: 0.002, high: 0.0032 };
    const AIM_PITCH = 1.35; // the aim stays within about 77° of level
    const aim = { yaw: 0, pitch: 0, dir: V(0, 0, 1) };
    function setAimDir() {
      const c = Math.cos(aim.pitch);
      aim.dir.set(Math.sin(aim.yaw) * c, Math.sin(aim.pitch), Math.cos(aim.yaw) * c);
    }
    function aimAtNose() {
      aim.yaw = Math.atan2(player.fwd.x, player.fwd.z);
      aim.pitch = clamp(Math.asin(clamp(player.fwd.y, -1, 1)), -AIM_PITCH, AIM_PITCH);
      setAimDir();
    }
    const pointerLocked = () => document.pointerLockElement === canvas;
    let lockLostAt = -1e9;
    function captureMouse() {
      if (pointerLocked() || !canvas.requestPointerLock) return;
      try {
        const r = canvas.requestPointerLock();
        if (r && r.catch) r.catch(() => {}); // refused (no click yet, or just released): click the view
      } catch (err) {
        // Older browsers throw instead; same fix.
      }
    }
    function releaseMouse() {
      if (pointerLocked()) document.exitPointerLock();
    }
    let autopilot = false; // debug/test: the player flies itself
    let debugStick = null; // debug/test: { pitch, roll, yaw } in -1..1 instead of the keyboard
    // Throttle: it stays where you leave it. W opens it, S closes it, and S held at idle
    // airbrakes. Above AB_ZONE is afterburner: the top speed, for as long as you like.
    const AB_ZONE = 0.85;
    const CRUISE_THROTTLE = 0.7;
    const TURN_DRAG = 0.233;

    // Lift and inertia (the player's jet). It flies along its flight path, u.path, not its nose.
    // Lift swings the path towards the nose in proportion to the angle of attack, and grows with
    // speed, so a fast jet follows the nose closely and a slow one mushes and sinks. Past
    // STALL_AOA lift falls away and the nose drops towards the path. Gravity bends the path down.
    // Arcade-scaled: gravity is about 2.5 times real, so climbs, banks and low speed are felt at
    // these speeds. Each airframe turns best at its corner speed: below it the wing runs out of
    // lift (faster than the speed falls, so the circle widens too); above it the airframe is held
    // to its g limit. Below its stall speed the wing stalls outright.
    const STALL_AOA = 0.3;
    const GRAVITY = 24;
    const INDUCED_DRAG = 0.09; // speed lost (m/s²) per m/s² of lift: pulling g costs speed
    /** Lift at speed v, in m/s² per radian of attack. */
    const liftAt = (v) => stats.lift * v * v * (v < stats.corner ? Math.sqrt(v / stats.corner) : 1);
    /** The fastest the jet can turn at speed v (rad/s): it peaks at the corner speed. */
    function turnEnvelope(v) {
      const x = v / stats.corner;
      return stats.peak * (x < 1 ? x ** 1.5 : 1 / x);
    }
    /** How fast the nose can pitch. Below the corner it outruns what the wing can turn the
     * flight path by, so a hard pull there can stall; above it, it keeps to the g limit. */
    function noseRate(v) {
      const x = v / stats.corner;
      return stats.peak * (x < 1 ? Math.max(0.55, x) : 1 / x);
    }
    const liftCurve = (a) => {
      const m = Math.abs(a);
      return Math.sign(a) * (m <= STALL_AOA ? m : Math.max(0.12, STALL_AOA - (m - STALL_AOA) * 0.8));
    };
    const pathRight = V();
    const pathAcc = V();
    function flyPath(u, dt) {
      const d = u.path;
      // Anything that sets the nose directly (a new sortie, a test) puts the path on it.
      if (!u.lastFwd || u.lastFwd.dot(u.fwd) < 0.99) d.copy(u.fwd);
      const right = pathRight.copy(LOCAL_RIGHT).applyQuaternion(u.quat);
      const along = d.dot(u.fwd);
      u.aoa = Math.atan2(-d.dot(u.up), along); // positive with the nose above the path
      u.slip = Math.atan2(-d.dot(right), along);
      // Stalled: pulled past the stall angle, or too slow for the wing to hold the jet up at all.
      // It stays stalled until the pull eases well below the stall angle and the speed is back.
      u.slowStall = u.speed < stats.stallSpeed * (u.stalled ? 1.12 : 1);
      u.stalled = u.slowStall || Math.abs(u.aoa) > (u.stalled ? STALL_AOA * 0.7 : STALL_AOA);
      const q = liftAt(u.speed);
      // A stalled wing gives about half its lift until it recovers.
      const cl = u.stalled ? Math.sign(u.aoa) * Math.max(0.12, Math.min(Math.abs(u.aoa), STALL_AOA) * 0.55) : liftCurve(u.aoa);
      const gMax = stats.peak * stats.corner * 1.15; // the airframe's g limit
      const lift = clamp(q * cl, -gMax, gMax);
      u.lift = Math.abs(lift);
      const acc = pathAcc.set(0, -GRAVITY, 0).addScaledVector(u.up, lift).addScaledVector(right, 0.5 * q * clamp(u.slip, -STALL_AOA, STALL_AOA));
      acc.addScaledVector(d, -acc.dot(d)); // only the part across the path turns it
      d.addScaledVector(acc, dt / Math.max(u.speed, 1)).normalize();
      // Stalled, the nose falls towards the path (which gravity is pulling down).
      if (u.stalled) nudgeNose(u, d, Math.max(0, Math.abs(u.aoa) - STALL_AOA * 0.7) * 4 + (u.slowStall ? 0.8 : 0.3), dt);
      u.lastFwd = (u.lastFwd || V()).copy(u.fwd);
    }

    /** Swing the nose towards a direction without changing the roll (used on the player). */
    function nudgeNose(u, dir, rate, dt) {
      const ang = Math.acos(clamp(u.fwd.dot(dir), -1, 1));
      tmpV2.crossVectors(u.fwd, dir);
      if (ang < 1e-4 || tmpV2.lengthSq() < 1e-8) return;
      tmpQ.setFromAxisAngle(tmpV2.normalize(), Math.min(ang, rate * dt));
      u.quat.premultiply(tmpQ).normalize();
      syncAxes(u);
    }

    /**
     * The mouse-aim flight assist: stick commands (-1..1) that put the nose on the aim point.
     * Near it, it flies the nose straight there with wings close to level; further off, it
     * rolls until the aim point is over the canopy and pulls. Just below the nose it pushes
     * rather than rolling inverted. Rates go through the same flight model as the keys.
     */
    function flightAssist(u, noseMax) {
      // The nose goes on the aim, raised by the angle of attack that holds the flight path up
      // against gravity, so the path ends on the aim too. (Steering the path itself overshoots:
      // it keeps turning while the angle of attack unwinds.) It allows for gravity only as far
      // as the wings are level: banked, the jet sinks below the aim unless you aim higher.
      const sag = Math.min(STALL_AOA, (GRAVITY * Math.sqrt(Math.max(0, 1 - aim.dir.y * aim.dir.y)) * Math.max(0, u.up.y)) / liftAt(Math.max(u.speed, 40)));
      const v = tmpV.copy(UP).addScaledVector(aim.dir, -aim.dir.y).normalize().multiplyScalar(sag).add(aim.dir).normalize();
      v.applyQuaternion(tmpQ.copy(u.quat).invert()); // x left, y up, z ahead
      const right = -v.x;
      const off = Math.acos(clamp(v.z, -1, 1));
      const rightWing = tmpV2.copy(LOCAL_RIGHT).applyQuaternion(u.quat);
      const bank = Math.atan2(-rightWing.y, u.up.y); // positive when banked right
      const side = Math.atan2(right, v.z);
      const fine = wrapAngle(clamp(side * 2.5, -0.6, 0.6) - bank);
      let big = Math.atan2(right, v.y);
      if (Math.abs(big) > 2.3 && off < 0.45) big -= Math.PI * Math.sign(big);
      const w = sstep(0.05, 0.3, off);
      const rollRate = 4.5 * lerp(fine, big, w);
      // Pitch on the aim point's height above the nose, but only once rolled towards it.
      const align = Math.max(0, Math.cos(big));
      const pitchRate = 3.2 * Math.atan2(v.y, v.z) * lerp(1, align * align, w);
      // An angle-of-attack limiter, like a fly-by-wire jet's: the assist eases the pull as it
      // nears the stall. (Flown by hand, nothing stops you stalling, and nothing stops a stall from
      // flying too slow.)
      const room = clamp((STALL_AOA * 0.95 - (u.aoa || 0)) / (STALL_AOA * 0.2), 0, 1);
      const pull = clamp(pitchRate / noseMax, -0.6, 1);
      return {
        roll: clamp(rollRate / (2.6 * (0.6 + 0.4 * stats.turn)), -1, 1),
        pitch: pull > 0 ? pull * room : pull,
        yaw: clamp((3 * side * (1 - w)) / 0.55, -1, 1),
      };
    }

    function flyPlayer(dt) {
      const u = player;
      if (u.gone) return;
      if (u.dying) return fallDown(u, dt);
      const st = stats;
      // Throttle: W (or Shift) opens it, S (or B) closes it; held at idle, S airbrakes.
      const thrDown = keysDown('KeyS', 'KeyB');
      if (keysDown('KeyW', 'ShiftLeft', 'ShiftRight')) u.throttle = Math.min(1, u.throttle + dt * 0.7);
      if (thrDown) u.throttle = Math.max(0, u.throttle - dt * 0.9);
      let brake = thrDown && u.throttle <= 0;
      // Flying by hand: arrows pitch, Q/E roll. A/D are the rudder either way.
      const up = keysDown('ArrowUp');
      const down = keysDown('ArrowDown');
      let pitch = prefs.pitch === 'flight' ? (down ? 1 : 0) - (up ? 1 : 0) : (up ? 1 : 0) - (down ? 1 : 0);
      let roll = (keysDown('KeyE') ? 1 : 0) - (keysDown('KeyQ') ? 1 : 0);
      let yaw = (keysDown('KeyD', 'ArrowRight') ? 1 : 0) - (keysDown('KeyA', 'ArrowLeft') ? 1 : 0);
      if (pointerLocked()) {
        const k = AIM_SENS[prefs.mouse] || AIM_SENS.med;
        aim.yaw -= mouse.dx * k;
        aim.pitch = clamp(aim.pitch - mouse.dy * k, -AIM_PITCH, AIM_PITCH);
        setAimDir();
      }
      mouse.dx = mouse.dy = 0;
      const byHand = !!debugStick || pitch !== 0 || roll !== 0;
      if (debugStick) ({ pitch = 0, roll = 0, yaw = 0 } = debugStick);
      if (autopilot) {
        const a = autopilotSteer(dt);
        u.throttle = a.boost || u.speed < st.corner ? 1 : CRUISE_THROTTLE;
        brake = false;
        steer(u, a.dir, Math.min(1.25 * st.turn, turnEnvelope(u.speed) * 1.05), dt);
        pitch = roll = yaw = 0;
        u.pitchRate = u.rollRate = u.yawRate = 0; // no turn drag or vapour from stale stick input
      }
      u.boosting = u.throttle > AB_ZONE && !brake;
      u.braking = brake;
      const noseMax = noseRate(u.speed);
      if (!autopilot && !byHand) {
        const a = flightAssist(u, noseMax);
        pitch = a.pitch;
        roll = a.roll;
        if (yaw) aim.yaw -= u.yawRate * dt; // the rudder swings the aim with the nose: a flat turn
        else yaw = a.yaw;
        setAimDir();
      }
      if (!autopilot) {
        // The flight model: pitch about the wings, roll about the nose, rudder about the roof.
        // A stalled wing answers the stick only weakly: the nose drops whatever you do.
        u.pitchRate += (pitch * noseMax * (u.stalled ? 0.35 : 1) - u.pitchRate) * Math.min(1, dt * 7);
        u.rollRate += (roll * 2.6 * (0.6 + 0.4 * st.turn) - u.rollRate) * Math.min(1, dt * 8);
        u.yawRate += (yaw * 0.55 - u.yawRate) * Math.min(1, dt * 6);
        tmpQ.setFromAxisAngle(LOCAL_RIGHT, u.pitchRate * dt);
        u.quat.multiply(tmpQ);
        tmpQ.setFromAxisAngle(LOCAL_FWD, u.rollRate * dt);
        u.quat.multiply(tmpQ);
        tmpQ.setFromAxisAngle(LOCAL_UP, -u.yawRate * dt);
        u.quat.multiply(tmpQ);
        u.quat.normalize();
        syncAxes(u);
      }
      // Stick released (flying by hand): the jet is trimmed for level flight. The nose settles
      // on the flight path, raised by the angle of attack that holds 1 g at this speed. Wings
      // level, that flies straight on; banked, only part of the lift holds it up, so it drops
      // and turns; climbing, the climb rolls over. Slow, the trim angle reaches the stall.
      if (byHand && !autopilot && pitch === 0 && yaw === 0) {
        const trim = Math.min(STALL_AOA * 1.1, GRAVITY / liftAt(Math.max(u.speed, 30)));
        const tgt = tmpV3.copy(u.path).addScaledVector(u.up, Math.tan(trim)).normalize();
        nudgeNose(u, tgt, 3 * Math.acos(clamp(u.fwd.dot(tgt), -1, 1)), dt);
      }
      // Flown by hand (or by the test pilot), the aim point follows the nose.
      if (byHand || autopilot) aimAtNose();
      // Ceiling: push the nose down.
      if (u.pos.y > CEILING && u.fwd.y > 0) nudgeNose(u, tmpV.set(u.fwd.x, 0, u.fwd.z).normalize(), 0.8, dt);
      flyPath(u, dt);
      // The engine pulls the speed towards what the throttle holds in level flight, gently
      // enough that gravity and turning can outrun it: a steep climb bleeds speed unless the
      // afterburner is lit, and a full pull at cruise loses about a fifth in four seconds.
      // Idle sits below every airframe's stall speed: left closed, the throttle stalls you.
      const idle = 50 * st.speed;
      const mil = 280 * st.speed;
      const target = u.boosting ? 390 * st.speed * st.burner : idle + (mil - idle) * Math.min(1, u.throttle / AB_ZONE) ** 0.6;
      const gap = target - u.speed;
      u.speed += (gap > 0 ? Math.min(gap * 0.8, u.boosting ? 34 * st.burner : 16) : Math.max(gap * (brake ? 0.8 : 0.4), brake ? -90 : -45)) * dt;
      u.speed -= (INDUCED_DRAG * u.lift + TURN_DRAG * 0.5 * Math.abs(u.yawRate) * u.speed) * dt;
      u.speed -= GRAVITY * u.path.y * dt; // climbing costs speed, diving gives it
      if (u.stalled) u.speed -= 10 * dt; // a stalled wing is mostly drag
      u.speed = clamp(u.speed, 30, 560);
      u.vel.copy(u.path).multiplyScalar(u.speed);
      u.pos.addScaledVector(u.vel, dt);
      // How hard the jet is pulling, as a share of the most it can pull at this speed (1: full).
      u.pull = (Math.abs(u.pitchRate) + Math.abs(u.yawRate) * 0.5) / noseMax;
      // Field repair mod.
      if (st.repair && simTime - u.lastHit > 4 && u.hp < st.maxHp) u.hp = Math.min(st.maxHp, u.hp + 2 * dt);
      syncZones(u); // repairs (and the test pilot's god mode) clear the damage sections
      // Ground, sea, and generated retro-futuristic structures.
      const ground = groundAt(u.pos.x, u.pos.z);
      if (u.pos.y < ground + 4) {
        u.pos.y = ground + 4;
        u.hp = 0;
        sortie.damageTaken += 999;
        playerDown(ground > 1 ? 'Crashed into the ground' : 'Crashed into the sea');
      } else if (u.alive && archColliders.length) {
        const hit = hitArchCollider(u.pos.x, u.pos.y, u.pos.z, u.radius || 7);
        if (hit) {
          u.hp = 0;
          sortie.damageTaken += 999;
          playerDown(`Crashed into ${hit.label}`);
        }
      }
      // Leaving the operation area.
      const out = Math.abs(u.pos.x) > ARENA || Math.abs(u.pos.z) > ARENA;
      sortie.outside = out ? sortie.outside + dt : 0;
      if (sortie.outside > OUT_OF_AREA_TIME && sortie.status === 'active') failSortie('You left the operation area');
    }

    function fallDown(u, dt) {
      u.dying -= dt;
      u.fwd.y -= dt * 0.5;
      u.fwd.normalize();
      tmpQ.setFromAxisAngle(LOCAL_FWD, dt * 4);
      u.quat.multiply(tmpQ);
      if (u.kind === 'air') {
        const right = tmpV.copy(LOCAL_RIGHT).applyQuaternion(u.quat);
        u.up.crossVectors(u.fwd, right).normalize().negate();
        setBasis(u);
      }
      u.vel.copy(u.fwd).multiplyScalar(Math.max(120, u.speed));
      u.pos.addScaledVector(u.vel, dt);
      u.trail += dt;
      if (u.trail > 0.03) {
        u.trail = 0;
        fire.add(u.pos.x, u.pos.y, u.pos.z, 0, 0, 0, 0.4, 10, 22, 1, 0.5, 0.15, 0.9);
        smoke.add(u.pos.x, u.pos.y, u.pos.z, 0, 4, 0, 3.5, 12, 45, 0.15, 0.14, 0.13, 0.8, 0.3);
      }
      const ground = groundAt(u.pos.x, u.pos.z);
      if (u.dying <= 0 || u.pos.y < ground + 2) {
        explosion(u.pos, 1.3);
        if (u.pos.y < 5) splash(u.pos, 1.5);
        u.dying = 0;
        u.gone = true;
        if (u.mesh && u.mesh.parent) u.mesh.parent.remove(u.mesh);
      }
    }

    // ---------------------------------------------------------------- AI
    function nearestMissileAt(u, maxDist) {
      let best = null;
      let bd = maxDist;
      for (const m of missiles) {
        if (m.target !== u || m.dead) continue;
        const d = m.pos.distanceTo(u.pos);
        if (d < bd) {
          bd = d;
          best = m;
        }
      }
      return best;
    }
    /** Enemy fighters other than u currently attacking the player. */
    const onPlayer = (u) => units.filter((f) => f !== u && f.kind === 'air' && f.team === 'red' && f.alive && !f.dying && f.ai.target === player && f.ai.state !== 'route').length;
    function chooseTarget(u) {
      const foes = airEnemiesOf(u.team);
      if (sortie.escortee && sortie.escortee.alive && u.team === 'red' && rand() < 0.55) return sortie.escortee;
      // Only a few enemies press home an attack on the player at once (aces always may).
      const full = u.team === 'red' && u.type !== 'ace' && onPlayer(u) >= FOE.onPlayer + (run.act >= 2 ? 1 : 0);
      let best = null;
      let bd = Infinity;
      for (const f of foes) {
        if (f === player && full) continue;
        let d = f.pos.distanceTo(u.pos);
        if (f === player) d *= u.team === 'red' ? 0.8 : 1;
        if (d < bd) {
          bd = d;
          best = f;
        }
      }
      if (!best && u.team === 'blue') {
        // Wingmen go after ground targets when the sky is clear.
        for (const f of units) if (f.alive && f.team === 'red' && !f.dying && f.kind !== 'air') return f;
      }
      return best;
    }

    function thinkAir(u, dt) {
      if (u.dying) return fallDown(u, dt);
      const ai = u.ai;
      ai.t -= dt;
      ai.missileCd -= dt;
      ai.gunCd -= dt;
      ai.retarget -= dt;
      let desired = tmpV3;
      const red = u.team === 'red';
      let rate = u.turn * (red ? FOE.turn[0] + FOE.turn[1] * u.skill : 0.75 + 0.35 * u.skill);
      let speedWant = u.cruise;
      if (ai.state === 'route') {
        const wp = ai.route[0];
        desired = V().subVectors(wp, u.pos);
        if (desired.length() < 350) {
          ai.route.shift();
          if (!ai.route.length) {
            if (sortie.onArrive) sortie.onArrive(u);
            ai.route = [u.pos.clone().addScaledVector(u.fwd, 6000)];
          }
        }
        desired.normalize();
        // Bombers' tail gunners cover the rear.
        if (u.team === 'red' && u.type === 'whale') tailGun(u);
      } else {
        if (!ai.target || !ai.target.alive || ai.target.dying || ai.retarget <= 0) {
          ai.target = chooseTarget(u);
          ai.retarget = 4 + rand() * 4;
          ai.lock = 0;
        }
        const threat = nearestMissileAt(u, 1300 + u.skill * 1200);
        if (threat && !threat.seen.has(u.id)) {
          threat.seen.add(u.id);
          if (rand() < (red ? FOE.evade[0] + FOE.evade[1] * u.skill : 0.15 + u.skill * 0.75)) {
            ai.state = 'evade';
            ai.t = 1.4 + rand() * 1.2;
            const away = V().subVectors(u.pos, threat.pos).normalize();
            ai.evade = V().crossVectors(away, UP).normalize().multiplyScalar(rand() < 0.5 ? 1 : -1).addScaledVector(UP, rand() < 0.5 ? 0.5 : -0.3).normalize();
            if (u.flares > 0 && rand() < u.skill) dropFlares(u);
          }
        }
        if (ai.state === 'evade') {
          desired.copy(ai.evade);
          rate *= 1.5;
          speedWant *= 1.15;
          if (ai.t <= 0) ai.state = 'engage';
        } else if (ai.state === 'extend') {
          desired.copy(ai.extend);
          speedWant *= 1.25;
          if (ai.t <= 0) ai.state = 'engage';
        } else if (ai.target) {
          const tg = ai.target;
          const dist = tg.pos.distanceTo(u.pos);
          const lead = clamp(dist / 900, 0, 1.6);
          desired.copy(tg.pos).addScaledVector(tg.vel, lead).sub(u.pos).normalize();
          const off = Math.acos(clamp(u.fwd.dot(desired), -1, 1));
          if (dist < 320 && off > 1.4 && tg.kind === 'air') {
            ai.state = 'extend';
            ai.t = 2 + rand() * 2;
            ai.extend = u.fwd.clone().addScaledVector(UP, 0.25).normalize();
          }
          weaponsAI(u, tg, dist, off, dt);
        } else if (red && player && player.alive) {
          // Waiting its turn: circle the fight a few kilometres out, at about the player's height.
          tmpV.subVectors(u.pos, player.pos).setY(0);
          const d = tmpV.length() || 1;
          tmpV.divideScalar(d);
          desired.set(-tmpV.z, 0, tmpV.x).multiplyScalar(u.id % 2 ? 1 : -1).addScaledVector(tmpV, clamp((FOE.holdOff - d) / 1500, -1, 1));
          desired.y = clamp((player.pos.y + 300 - u.pos.y) / 1500, -0.3, 0.3);
          desired.normalize();
          speedWant *= 0.9;
        } else {
          // Nothing to fight: orbit home.
          tmpV.subVectors(ai.home, u.pos);
          tmpV.y = 0;
          desired.copy(tmpV.length() > 1500 ? tmpV.normalize() : V().crossVectors(UP, u.fwd).normalize().multiplyScalar(-1).add(u.fwd).normalize());
        }
      }
      avoidGround(u, desired);
      steer(u, desired, rate, dt);
      u.speed += clamp(speedWant - u.speed, -60 * dt, 60 * dt);
      u.vel.copy(u.fwd).multiplyScalar(u.speed);
      u.pos.addScaledVector(u.vel, dt);
      if (u.pos.y < groundAt(u.pos.x, u.pos.z) + 3) {
        u.hp = 0;
        destroy(u, null);
      }
      if (u.hp < u.maxHp * 0.45) {
        u.trail += dt;
        if (u.trail > 0.08) {
          u.trail = 0;
          smoke.add(u.pos.x, u.pos.y, u.pos.z, 0, 2, 0, 2.5, 6, 24, 0.2, 0.2, 0.2, 0.6, 0.3);
        }
      }
    }

    function avoidGround(u, desired) {
      // Mountains rise fast: look 900 m and 1.8 km ahead.
      const ahead = Math.max(groundAt(u.pos.x, u.pos.z), groundAt(u.pos.x + u.fwd.x * 900, u.pos.z + u.fwd.z * 900), groundAt(u.pos.x + u.fwd.x * 1800, u.pos.z + u.fwd.z * 1800) - 150);
      const margin = u.kind === 'air' && AIR[u.type] && AIR[u.type].bomber ? 250 : 380;
      const sinking = Math.min(0, u.fwd.y) * (u.speed || 250) * 2.5; // where we'll be in 2.5 s
      if (u.pos.y + sinking < ahead + margin) {
        desired.y = Math.max(desired.y, 0.55);
        desired.normalize();
      }
      if (u.pos.y > CEILING - 400) {
        desired.y = Math.min(desired.y, -0.2);
        desired.normalize();
      }
      const edge = ARENA * 0.9;
      if (Math.abs(u.pos.x) > edge || Math.abs(u.pos.z) > edge) {
        tmpV.set(-u.pos.x, 0, -u.pos.z).normalize();
        desired.lerp(tmpV, 0.6).normalize();
      }
    }

    function weaponsAI(u, tg, dist, off, dt) {
      const red = u.team === 'red';
      // Silenced by an EMP, or shooting at a player hidden by the stealth field: hold fire.
      if (u.stunT > simTime || (tg === player && player.cloakT > simTime)) {
        u.ai.lock = 0;
        return;
      }
      const wingBoost = !red && stats.wingTrain ? 2 : 1;
      // Guns when lined up and close.
      // Guns fire in short bursts, then pause.
      if (tg.kind === 'air' && dist < 850 && off < 0.08 && ai_ready(u.ai, 'gunCd')) {
        u.ai.gunCd = 0.1;
        u.ai.burst = (u.ai.burst || 0) + 1;
        if (u.ai.burst >= (red ? FOE.burst : 12)) {
          u.ai.burst = 0;
          u.ai.gunCd = red ? 2 + rand() * 2.5 : 1.4 + rand() * 2.2;
        }
        const spread = (1 - u.skill) * (red ? 0.07 : 0.05) + (red ? 0.015 : 0.01);
        const from = u.pos.clone().addScaledVector(u.fwd, 12);
        fireBullet(u, from, u.fwd, spread, red ? FOE.gunDmg : 6);
        muzzle(u, from, 0.6);
      }
      // Missiles need a lock first. The player's stealth and jammer slow enemy locks.
      if (dist < ENEMY_MISSILE.range && off < 0.4 && u.ai.missileCd <= 0) {
        const slow = tg === player ? stats.stealth * stats.jam : 1;
        u.ai.lock += dt / slow;
        if (u.ai.lock > (red ? FOE.lock : 1.1)) {
          launchMissile(u, tg, { speed: ENEMY_MISSILE.speed, turn: (red ? ENEMY_MISSILE.turn : ALLY_MISSILE_TURN) * (0.85 + u.skill * 0.25), dmg: red ? ENEMY_MISSILE.dmg : 90, life: ENEMY_MISSILE.life, kind: red ? 'enemy' : 'ally' });
          u.ai.lock = 0;
          u.ai.missileCd = (AIR[u.type].missileCd || 8) * (1.3 - u.skill * 0.5) * (red ? FOE.missileCd : 1 / wingBoost) + rand() * 3;
          if (!red && rand() < 0.35) radio(u.name, 'Fox two!');
          if (red && tg === player && rand() < FOE.breakOff) {
            // Shot taken: break away for a few seconds before coming round again.
            u.ai.state = 'extend';
            u.ai.t = 2.5 + rand() * 2;
            u.ai.extend = u.fwd.clone().addScaledVector(UP, 0.25).normalize();
          }
        }
      } else u.ai.lock = Math.max(0, u.ai.lock - dt);
    }
    const ai_ready = (ai, key) => ai[key] <= 0;

    function tailGun(u) {
      if (!player || !player.alive || u.ai.gunCd > 0) return;
      const d = tmpV.subVectors(player.pos, u.pos);
      const dist = d.length();
      if (dist > 750) return;
      d.normalize();
      if (d.dot(u.fwd) > -0.6) return; // only covers the rear
      u.ai.gunCd = 0.24;
      const from = u.pos.clone().addScaledVector(u.fwd, -12 * AIR[u.type].scale);
      const lead = tmpV2.copy(player.pos).addScaledVector(player.vel, dist / BULLET_SPEED).sub(from).normalize();
      fireBullet(u, from, lead, 0.08, 1.2);
      muzzle(u, from, 0.5);
    }

    // ---------------------------------------------------------------- ground and ship defences
    function thinkGround(u, dt) {
      if (u.kind === 'part') updatePart(u);
      if (!u.alive) {
        if (u.wreck > 0) {
          u.wreck -= dt;
          if (rand() < dt * 8) smoke.add(u.pos.x + (rand() - 0.5) * u.radius, u.pos.y, u.pos.z + (rand() - 0.5) * u.radius, 0, 18, 0, 4, 14, 60, 0.12, 0.12, 0.12, 0.7, 0.1);
          if (rand() < dt * 5) fire.add(u.pos.x, u.pos.y, u.pos.z, 0, 8, 0, 0.5, 10, 20, 1, 0.5, 0.1, 0.8);
        }
        if (u.sinking && u.mesh.position.y > -30) u.mesh.position.y -= dt * 2.5;
        return;
      }
      if (u.ship && u.shipSpeed) {
        u.mesh.position.addScaledVector(u.fwd, u.shipSpeed * dt);
        u.pos.addScaledVector(u.fwd, u.shipSpeed * dt);
        u.vel.copy(u.fwd).multiplyScalar(u.shipSpeed);
        if (rand() < dt * 6) smoke.add(u.mesh.position.x - u.fwd.x * 40, 1, u.mesh.position.z - u.fwd.z * 40, 0, 0, 0, 3, 10, 30, 0.9, 0.95, 1, 0.5, 0);
      }
      const spin = u.mesh.userData.spin;
      if (spin && u.type === 'radar') spin.rotation.y += dt * 1.2;
      const t = u.type;
      const samLike = t === 'sam' || t === 'corvette' || t === 'launcher';
      const aaLike = t === 'aa' || t === 'corvette' || t === 'turret';
      if (u.stunT > simTime) {
        if (rand() < dt * 6) fire.add(u.pos.x + (rand() - 0.5) * u.radius, u.pos.y + 6, u.pos.z + (rand() - 0.5) * u.radius, 0, 20, 0, 0.25, 4, 1, 0.45, 1, 0.95, 1);
        return;
      }
      const foes = airEnemiesOf(u.team).filter((f) => !(f === player && player.cloakT > simTime));
      if (!foes.length) return;
      let tg = null;
      let td = Infinity;
      for (const f of foes) {
        const d = f.pos.distanceTo(u.pos);
        const w = f === player ? d * 0.7 : d;
        if (w < td) {
          td = w;
          tg = f;
        }
      }
      if (!tg) return;
      const dist = tg.pos.distanceTo(u.pos);
      if (spin && t !== 'radar') spin.rotation.y = Math.atan2(tg.pos.x - u.pos.x, tg.pos.z - u.pos.z) - (u.mesh.rotation.y || 0);
      if (samLike) {
        u.cd -= dt;
        if (u.cd <= 0 && dist < SAM_MISSILE.range && tg.pos.y > groundAt(tg.pos.x, tg.pos.z) + 60) {
          u.cd = (t === 'launcher' ? 8.5 : 10) * (1.25 - u.skill * 0.5) * FOE.samCd + rand() * 3;
          launchMissile(u, tg, { speed: SAM_MISSILE.speed, turn: SAM_MISSILE.turn, dmg: SAM_MISSILE.dmg, life: SAM_MISSILE.life, kind: 'sam', from: u.pos.clone().add(V(0, 10, 0)), dir: V(0, 1, 0) });
        }
      }
      if (aaLike) {
        u.aaCd -= dt;
        if (u.aaCd <= 0 && dist < 1900) {
          u.aaCd = FOE.flakCd[0] + rand() * FOE.flakCd[1];
          const flight = dist / 900;
          const err = (1.2 - u.skill) * 110 + 35;
          const p = tg.pos.clone().addScaledVector(tg.vel, flight).add(V((rand() - 0.5) * err * 2, (rand() - 0.5) * err * 2, (rand() - 0.5) * err * 2));
          sortie.flak.push({ p, t: flight * 0.35 });
        }
      }
    }

    // ================================================================ weapons
    /** A muzzle flash and a stippled puff of gun smoke that the aircraft leaves behind. */
    function muzzle(u, at, size) {
      fire.add(at.x, at.y, at.z, u.vel.x, u.vel.y, u.vel.z, 0.05, 3.2 * size, 1.4 * size, 1, 0.85, 0.45, 1);
      if (Math.random() < size) haze.add(at.x, at.y, at.z, u.vel.x + (Math.random() - 0.5) * 6, u.vel.y + 2 + (Math.random() - 0.5) * 6, u.vel.z + (Math.random() - 0.5) * 6, 0.55 + Math.random() * 0.35, 1.2 * size, 6.5 * size, 0.8, 0.8, 0.82, 0.75, 4);
    }
    /** Smoke where a missile leaves its rail or tube: a puff off a jet, a billowing cloud off a ship or launcher. */
    function launchSmoke(owner, from, fromGround) {
      fire.add(from.x, from.y, from.z, 0, 0, 0, 0.12, fromGround ? 14 : 5, fromGround ? 30 : 10, 1, 0.8, 0.45, 1);
      if (fromGround) {
        const v = owner.vel || UP;
        puff(from, smokeV.set(v.x * 0.5, 14, v.z * 0.5), 14, 36, 8, 34, 3.2, 0.88, 0.9);
        // Backblast: a ring of smoke rolling out across the deck or the ground.
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          haze.add(from.x, from.y - 6, from.z, Math.cos(a) * 34, 3, Math.sin(a) * 34, 2.6 + Math.random(), 10, 36, 0.8, 0.8, 0.82, 0.8, 0.9);
        }
      } else puff(from, smokeV.copy(owner.vel).multiplyScalar(0.6), 6, 16, 2.5, 13, 1.3, 0.9, 1.2);
    }
    const smokeV = V();
    function fireBullet(owner, from, dir, spread, dmg) {
      if (bullets.length > TRACERS - 2) return;
      const d = dir.clone();
      if (spread) d.add(V((rand() - 0.5) * spread * 2, (rand() - 0.5) * spread * 2, (rand() - 0.5) * spread * 2)).normalize();
      const v = d.multiplyScalar(BULLET_SPEED).add(owner.vel);
      bullets.push({ x: from.x, y: from.y, z: from.z, vx: v.x, vy: v.y, vz: v.z, life: 1.4, owner, team: owner.team, dmg });
    }

    const missileGeo = G('missile', () => cyl(0.35, 0.35, 4, 6));
    const missileMat = P(0xe9ecef);
    function launchMissile(owner, target, o) {
      const from = o.from || owner.pos.clone().addScaledVector(owner.up || UP, -2).addScaledVector(V().crossVectors(owner.up || UP, owner.fwd || LOCAL_FWD).normalize(), (owner.pylon = -(owner.pylon || 1)) * 4);
      const mesh = new THREE.Mesh(missileGeo, missileMat);
      entityGroup.add(mesh);
      const hostile = o.kind === 'enemy' || o.kind === 'sam';
      const m = {
        pos: from,
        dir: (o.dir || owner.fwd).clone(),
        speed: o.dir ? 120 : owner.speed || 200,
        maxSpeed: o.speed,
        turn: o.turn,
        dmg: o.dmg,
        life: o.life,
        armed: 0.25,
        owner,
        team: owner.team,
        target,
        kind: o.kind,
        // Enemy missiles aim less far ahead and need a closer pass to go off, so a well-timed
        // hard break (missile on your beam, then pull as it closes) beats most of them.
        lead: o.lead !== undefined ? o.lead : hostile ? 0.5 : 1,
        fuse: o.fuse !== undefined ? o.fuse : hostile ? 8 : 16, // proximity fuse beyond the target's radius
        // Share of its turn rate an enemy missile loses inside EVADE_RANGE of a player who is
        // pulling hard (most of what the jet can pull at its speed): a hard break as it closes in
        // makes it overshoot.
        evade: o.evade !== undefined ? o.evade : hostile ? 0.5 : 0,
        blast: o.blast || 0, // heavy missiles: half damage to everything else within this
        trail: 0,
        mesh,
        seen: new Set(),
        warned: false,
      };
      missiles.push(m);
      launchSmoke(owner, from, Boolean(o.from));
      if (owner === player) {
        audio.play('missile');
        sortie.fired += 1;
        shake(o.blast ? 0.22 : 0.1);
      }
      return m;
    }

    function dropFlares(u) {
      for (let i = 0; i < 6; i++) {
        const v = u.vel.clone().multiplyScalar(0.3).add(V((rand() - 0.5) * 120, -40 - rand() * 60, (rand() - 0.5) * 120));
        flares.push({ pos: u.pos.clone(), vel: v, life: 2.6, alive: true });
      }
      if (u.flares !== undefined && u !== player) u.flares -= 1;
      // Missiles chasing this aircraft may follow a flare instead.
      const decoy = flares[flares.length - 1];
      for (const m of missiles) {
        if (m.target !== u || m.dead) continue;
        if (m.pos.distanceTo(u.pos) < 3200 && rand() < (u === player ? 0.88 : 0.6)) m.target = decoy;
      }
    }

    function updateMissiles(dt) {
      for (const m of missiles) {
        if (m.dead) continue;
        m.life -= dt;
        m.armed -= dt;
        m.speed = Math.min(m.maxSpeed, m.speed + 420 * dt);
        const tg = m.target;
        if (tg && (tg.alive === false || tg.dying)) m.target = null;
        else if (tg) {
          const dist = tg.pos.distanceTo(m.pos);
          const tgo = clamp(dist / Math.max(200, m.speed), 0, 3);
          tmpV.copy(tg.pos).addScaledVector(tg.vel, tgo * m.lead).sub(m.pos).normalize();
          const ang = Math.acos(clamp(m.dir.dot(tmpV), -1, 1));
          if (ang > 1.45 && m.armed < 0) {
            m.target = null; // overshot: it can't turn back
            if (m.owner === player) sortie.mout.lost += 1;
            if (m.owner === player && tg.alive) say('Missed', '#c9d1d9', 1);
            if (tg === player) say('Evaded', '#46d369', 1);
          } else if (ang > 1e-4) {
            tmpV2.crossVectors(m.dir, tmpV).normalize();
            let turn = m.turn;
            if (tg === player && m.evade && dist < EVADE_RANGE) turn *= 1 - m.evade * clamp((player.pull - 0.47) / 0.4, 0, 1);
            m.dir.applyAxisAngle(tmpV2, Math.min(ang, (m.armed > 0 ? 0.3 : 1) * turn * dt)).normalize();
          }
        }
        const step = m.speed * dt;
        const prev = tmpV3.copy(m.pos);
        m.pos.addScaledVector(m.dir, step);
        m.mesh.position.copy(m.pos);
        m.mesh.quaternion.setFromUnitVectors(LOCAL_FWD, m.dir);
        m.trail += dt;
        if (m.trail > 0.025) {
          m.trail = 0;
          smoke.add(m.pos.x - m.dir.x * 3, m.pos.y - m.dir.y * 3, m.pos.z - m.dir.z * 3, 0, 0, 0, m.kind === 'sam' ? 2.2 : 1.6, 3, 14, 0.85, 0.86, 0.88, 0.55, 0);
          fire.add(m.pos.x - m.dir.x * 3, m.pos.y - m.dir.y * 3, m.pos.z - m.dir.z * 3, 0, 0, 0, 0.06, 4, 2, 1, 0.75, 0.4, 1);
        }
        // Proximity fuse against anything on the other side.
        if (m.armed <= 0) {
          for (const u of units) {
            if (!u.alive || u.dying || u.team === m.team || u === m.dodgedBy) continue;
            const fuse = u.radius + (u === m.target ? m.fuse : 6);
            if (segDist(prev, m.pos, u.pos) < fuse) {
              // Aces usually jink out of missiles that come at them from the front.
              if (u.type === 'ace' && m.dir.dot(u.fwd) < -0.3 && rand() < 0.25 + 0.45 * u.skill) {
                m.dodgedBy = u;
                m.target = null;
                if (m.owner === player) say(`${u.name} dodged — get on their tail`, '#ffd166', 1.6);
                continue;
              }
              detonate(m, u);
              break;
            }
          }
          if (!m.dead && m.target && m.target.life !== undefined && m.target.pos.distanceTo(m.pos) < 30) {
            m.dead = true; // decoyed by a flare
            flak(m.pos);
          }
        }
        // Close to a ground target the seeker ignores the terrain (arcade forgiveness: it would
        // otherwise clip the slope the target sits on).
        const terminal = m.target && m.target.kind !== 'air' && m.target.pos && m.target.pos.distanceTo(m.pos) < 150;
        if (!m.dead && !terminal && m.pos.y < groundAt(m.pos.x, m.pos.z)) {
          m.dead = true;
          if (m.owner === player) sortie.mout.ground += 1;
          explosion(m.pos, 0.6);
          if (m.pos.y < 3) splash(m.pos);
          if (m.blast) missileBlast(m, null);
          // A near miss on a ground target or ship still does damage.
          else for (const u of units) {
            if (!u.alive || u.dying || u.team === m.team || u.kind === 'air') continue;
            if (u.pos.distanceTo(m.pos) < u.radius + 30) {
              if (m.owner === player) sortie.hits += 1;
              damage(u, m.dmg, m.owner);
              break;
            }
          }
        }
        if (!m.dead && m.life <= 0) {
          m.dead = true;
          if (m.owner === player) sortie.mout.expired += 1;
          flak(m.pos);
        }
      }
      for (const m of missiles) if (m.dead && m.mesh.parent) entityGroup.remove(m.mesh);
      missiles = missiles.filter((m) => !m.dead);
    }
    function detonate(m, u) {
      m.dead = true;
      if (m.owner === player) sortie.hits += 1;
      explosion(m.pos, 0.7, u.vel);
      // An enemy aircraft always takes at least two missiles: one hit takes at most 55% of it.
      const dmg = u.kind === 'air' && u.team === 'red' ? Math.min(m.dmg, u.maxHp * MISSILE_HIT_CAP) : m.dmg;
      damage(u, dmg, m.owner, m.kind, m.pos);
      if (m.blast) missileBlast(m, u);
    }
    /** A heavy warhead's blast: half damage to every other enemy within its radius. */
    function missileBlast(m, hit) {
      explosion(m.pos, 1.5);
      shock.add(m.pos, m.blast * 1.4, 0.6);
      for (const u of units) {
        if (u === hit || !u.alive || u.dying || u.team === m.team) continue;
        if (u.pos.distanceTo(m.pos) - u.radius > m.blast) continue;
        const dmg = u.kind === 'air' && u.team === 'red' ? Math.min(m.dmg / 2, u.maxHp * MISSILE_HIT_CAP) : m.dmg / 2;
        damage(u, dmg, m.owner, m.kind, m.pos);
      }
    }
    /** Distance from point c to the segment a-b. */
    function segDist(a, b, c) {
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const abz = b.z - a.z;
      const len2 = abx * abx + aby * aby + abz * abz || 1;
      const t = clamp(((c.x - a.x) * abx + (c.y - a.y) * aby + (c.z - a.z) * abz) / len2, 0, 1);
      const dx = a.x + abx * t - c.x;
      const dy = a.y + aby * t - c.y;
      const dz = a.z + abz * t - c.z;
      return Math.sqrt(dx * dx + dy * dy + dz * dz);
    }

    const segA = V();
    const segB = V();
    function updateBullets(dt) {
      let n = 0;
      for (const b of bullets) {
        b.life -= dt;
        segA.set(b.x, b.y, b.z);
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        segB.set(b.x, b.y, b.z);
        let hit = false;
        for (const u of units) {
          if (!u.alive || u.dying || u.team === b.team) continue;
          if (Math.abs(u.pos.x - b.x) > 200 || Math.abs(u.pos.z - b.z) > 200) continue;
          if (segDist(segA, segB, u.pos) < u.radius + 3) {
            damage(u, b.dmg, b.owner, 'gun', b);
            hit = true;
            if (rand() < 0.4) fire.add(b.x, b.y, b.z, 0, 0, 0, 0.12, 4, 8, 1, 0.8, 0.4, 1);
            break;
          }
        }
        if (hit || b.life <= 0 || b.y < groundAt(b.x, b.z)) continue;
        bullets[n++] = b;
      }
      bullets.length = n;
    }

    function updateBombs(dt) {
      for (const b of bombs) {
        if (b.dead) continue;
        b.life -= dt;
        b.vel.y -= (b.rocket ? 8 : 60) * dt;
        const prev = tmpV3.copy(b.pos);
        b.pos.addScaledVector(b.vel, dt);
        b.mesh.position.copy(b.pos);
        b.mesh.quaternion.setFromUnitVectors(LOCAL_FWD, tmpV.copy(b.vel).normalize());
        if (b.rocket) {
          fire.add(b.pos.x, b.pos.y, b.pos.z, 0, 0, 0, 0.05, 3, 2, 1, 0.7, 0.3, 1);
          if (rand() < 0.5) smoke.add(b.pos.x, b.pos.y, b.pos.z, 0, 0, 0, 0.9, 2, 8, 0.8, 0.8, 0.8, 0.4, 0);
          for (const u of units) {
            if (!u.alive || u.dying || u.team === 'blue') continue;
            if (segDist(prev, b.pos, u.pos) < u.radius + 6) {
              b.dead = true;
              break;
            }
          }
        }
        const ground = groundAt(b.pos.x, b.pos.z);
        // A cluster bomb bursts 160 m up into a ring of bomblets.
        if (b.cluster && !b.dead && b.vel.y < 0 && b.pos.y - Math.max(0, ground) < 160) {
          for (let i = 0; i < b.cluster; i++) {
            const a = (i / b.cluster) * Math.PI * 2 + rand() * 0.6;
            const r = 20 + rand() * 22;
            const mesh = new THREE.Mesh(G('bomblet', () => cyl(0.35, 0.35, 1.4, 5)), P(0x4a4f55));
            entityGroup.add(mesh);
            bombs.push({ pos: b.pos.clone(), vel: b.vel.clone().add(V(Math.cos(a) * r, -4, Math.sin(a) * r)), life: 20, mesh, blast: b.blast, dmg: b.dmg, small: true });
          }
          flak(b.pos);
          b.dead = true;
          continue;
        }
        if (b.dead || b.pos.y <= ground + 1 || b.life <= 0) {
          b.dead = true;
          explosion(b.pos, b.rocket ? 0.6 : b.small ? 0.8 : 1.3);
          if (ground < 1) splash(b.pos, b.rocket || b.small ? 0.6 : 1.4);
          for (const u of units) {
            if (!u.alive || u.dying || u.team === 'blue') continue;
            const d = u.pos.distanceTo(b.pos) - u.radius;
            if (d < b.blast) damage(u, b.dmg * (d < b.blast * 0.4 ? 1 : 0.5), player);
          }
        }
      }
      for (const b of bombs) if (b.dead && b.mesh.parent) entityGroup.remove(b.mesh);
      bombs = bombs.filter((b) => !b.dead);
    }

    function updateFlares(dt) {
      for (const f of flares) {
        f.life -= dt;
        f.vel.y -= 30 * dt;
        f.pos.addScaledVector(f.vel, dt);
        fire.add(f.pos.x, f.pos.y, f.pos.z, 0, 0, 0, 0.12, 9, 5, 1, 0.85, 0.5, 1);
        if (rand() < 0.5) smoke.add(f.pos.x, f.pos.y, f.pos.z, 0, 0, 0, 1.6, 3, 10, 0.9, 0.9, 0.9, 0.5, 0);
        if (f.life <= 0) f.alive = false;
      }
      flares = flares.filter((f) => f.alive);
    }

    // ================================================================ run stats
    /** Whether the run owns an upgrade (older saves counted levels; any level counts). */
    const owns = (id) => Boolean(run && run.mods[id]);
    const PLATING = 50;
    function computeStats() {
      const af = AIRFRAMES[run.airframe];
      const sp = SPECIALS[run.special];
      // The turn envelope (see turnEnvelope): the best turn rate, at the corner speed, and lift
      // enough to reach it there without stalling.
      const corner = af.corner / 3.6;
      const peak = 1.65 * af.turn;
      const lift = (1.1 * peak) / (STALL_AOA * corner);
      return {
        maxHp: af.hp + (owns('plating') ? PLATING : 0),
        speed: af.speed,
        turn: af.turn,
        corner,
        peak,
        lift,
        // Below this the wing can't hold the jet up even at the stall angle (lift ∝ v^2.5 here).
        stallSpeed: ((GRAVITY * Math.sqrt(corner)) / (lift * STALL_AOA)) ** 0.4,
        missiles: Math.round(af.missiles * (owns('racks') ? 1.75 : 1)),
        specialAmmo: Math.round(sp.ammo * (owns('stock') ? 2 : 1)),
        dmg: owns('warhead') ? 1.5 : 1,
        seeker: owns('seeker') ? 1.5 : 1,
        lockTime: owns('quicklock') ? 0.5 : 1,
        reach: owns('reach') ? 1.4 : 1,
        reload: owns('reload') ? 0.5 : 1,
        gunDmg: GUN_DMG * (af.gun || 1) * (owns('cannon') ? 2 : 1),
        burner: owns('burner') ? 1.15 : 1,
        flares: 2 + (owns('flarepod') ? 2 : 0),
        credits: owns('salvage') ? 1.4 : 1,
        jam: owns('jammer') ? 2 : 1,
        stealth: af.stealth ? 2 : 1,
        repair: owns('repair'),
        wingTrain: owns('wingtrain'),
      };
    }

    // ================================================================ player weapons
    const isFoe = (u) => u.alive && !u.dying && u.team === 'red';
    function targetable(u) {
      return isFoe(u) && !(u.shielded && u.shielded()) && u.kind !== 'boss';
    }
    function angleTo(u, p) {
      tmpV.subVectors(p, u.pos).normalize();
      return Math.acos(clamp(u.fwd.dot(tmpV), -1, 1));
    }
    /** Best target ahead: objectives first, then whatever is nearest the nose. */
    function autoTarget() {
      let best = null;
      let score = Infinity;
      for (const u of units) {
        if (!targetable(u)) continue;
        const d = u.pos.distanceTo(player.pos);
        const s = (angleTo(player, u.pos) * 3 + d / 4000) * (u.isTarget ? 0.75 : 1) * (u.kind === 'air' ? 0.85 : 1);
        if (s < score) {
          score = s;
          best = u;
        }
      }
      return best;
    }
    const targetHistory = new Map();
    const TARGET_HYSTERESIS_MS = 5000;
    function screenCenterDist(u) {
      tmpV.copy(u.pos).project(camera);
      const d = Math.hypot(tmpV.x, tmpV.y);
      return tmpV.z <= 1 ? d : 100 + d;
    }
    function cycleTarget() {
      const list = units.filter(targetable);
      if (!list.length) return;
      if (list.length === 1) {
        player.target = list[0];
        player.lock = 0;
        player.locks = [];
        return;
      }
      const now = performance.now();
      for (const [u, t] of targetHistory) {
        if (!targetable(u) || now - t > TARGET_HYSTERESIS_MS) targetHistory.delete(u);
      }
      if (player.target && targetable(player.target)) {
        targetHistory.set(player.target, now);
      }
      const candidates = list.filter((u) => u !== player.target);
      candidates.sort((a, b) => {
        const aRecent = targetHistory.has(a);
        const bRecent = targetHistory.has(b);
        if (aRecent !== bRecent) return aRecent ? 1 : -1;
        if (aRecent && bRecent) {
          const dt = targetHistory.get(a) - targetHistory.get(b);
          if (Math.abs(dt) > 150) return dt;
        }
        return screenCenterDist(a) - screenCenterDist(b);
      });
      player.target = candidates[0];
      targetHistory.set(player.target, now);
      player.lock = 0;
      player.locks = [];
    }
    function lockParams() {
      if (player.weapon === 'msl') return { range: MISSILE.range * stats.reach, cone: MISSILE.cone, lockTime: MISSILE.lockTime * stats.lockTime, locks: 1 };
      const sp = SPECIALS[run.special];
      if (!sp.locks) return null;
      return { range: sp.range * stats.reach, cone: sp.cone, lockTime: sp.lockTime * stats.lockTime, locks: sp.locks };
    }
    const inLockZone = (u, lp) => u.pos.distanceTo(player.pos) < lp.range && angleTo(player, u.pos) < lp.cone;

    function playerWeapons(dt, firePressed) {
      const p = player;
      if (!p || !p.alive) return;
      if (!p.target || !targetable(p.target)) {
        p.target = autoTarget();
        p.lock = 0;
      }
      for (let i = 0; i < p.rails.length; i++) p.rails[i] = Math.max(0, p.rails[i] - dt);
      p.spT = Math.max(0, p.spT - dt);
      // Flares recharge one at a time.
      if (p.flares < stats.flares) {
        p.flareT += dt;
        if (p.flareT >= FLARE_RECHARGE) {
          p.flareT = 0;
          p.flares += 1;
        }
      }
      // Locking.
      const lp = lockParams();
      const wasLocked = p.lock >= 1 || p.locks.some((l) => l.p >= 1);
      if (lp && lp.locks > 1) {
        p.locks = p.locks.filter((l) => targetable(l.u) && inLockZone(l.u, lp));
        if (p.locks.length < lp.locks) {
          const cands = units
            .filter((u) => targetable(u) && !p.locks.some((l) => l.u === u) && inLockZone(u, lp))
            .sort((a, b) => (a === p.target ? -1 : b === p.target ? 1 : angleTo(p, a.pos) - angleTo(p, b.pos)));
          for (const u of cands.slice(0, lp.locks - p.locks.length)) p.locks.push({ u, p: 0 });
        }
        p.locks.forEach((l, i) => (l.p = Math.min(1, l.p + dt / (lp.lockTime * (1 + i * 0.35)))));
        p.lock = 0;
      } else if (lp) {
        p.locks = [];
        if (p.target && inLockZone(p.target, lp)) {
          const before = p.lock;
          p.lock = Math.min(1, p.lock + dt / lp.lockTime);
          if (before < 1 && Math.floor(before * 4) !== Math.floor(p.lock * 4)) audio.play('locking');
        } else p.lock = Math.max(0, p.lock - dt * 3);
      } else {
        p.lock = 0;
        p.locks = [];
      }
      const isLocked = p.lock >= 1 || p.locks.some((l) => l.p >= 1);
      if (isLocked && !wasLocked) audio.play('lock');

      // Gun: hold J or the left mouse button.
      const gunHeld = keysDown('KeyJ') || mouse.gun || (autopilot && autoGun());
      p.firing = Boolean(gunHeld);
      p.gunT -= dt;
      if (gunHeld) {
        while (p.gunT <= 0) {
          p.gunT += 1 / GUN_RATE;
          const aim = gunAim();
          // One cannon on the centreline: a single stream of tracer.
          const from = p.pos.clone().addScaledVector(p.fwd, 9).addScaledVector(p.up, -0.4);
          fireBullet(p, from, aim, 0.004, stats.gunDmg);
          muzzle(p, from, 1);
          if (rand() < 0.35) audio.play('gun');
        }
      } else p.gunT = Math.max(0, p.gunT);
      if (firePressed || (autopilot && isLocked && p.weapon === 'msl' && clearShot(p, p.target))) fireSelected();
      // The test pilot flares at missiles about a second out.
      if (autopilot && p.flares >= 1 && missiles.some((m) => !m.dead && m.target === p && m.pos.distanceTo(p.pos) < 700)) playerFlares();
    }

    /** The gun leads a target near the crosshair (gentle aim assist). */
    function gunAim() {
      const p = player;
      const tg = p.target;
      if (tg && tg.kind === 'air') {
        const d = tg.pos.distanceTo(p.pos);
        if (d < 1300) {
          const t = d / BULLET_SPEED;
          tmpV3.copy(tg.pos).addScaledVector(tg.vel, t).addScaledVector(p.vel, -t).sub(p.pos).normalize();
          if (Math.acos(clamp(p.fwd.dot(tmpV3), -1, 1)) < 0.05) return tmpV3.clone();
        }
      }
      return p.fwd.clone();
    }
    function autoGun() {
      const tg = player.target;
      return !!tg && tg.kind === 'air' && tg.pos.distanceTo(player.pos) < 900 && angleTo(player, tg.pos) < 0.12;
    }

    function fireSelected() {
      const p = player;
      if (p.weapon === 'msl') {
        if (p.missiles <= 0) return say('Out of missiles', '#c9d1d9', 1.2);
        const rail = p.rails.findIndex((t) => t <= 0);
        if (rail < 0) return;
        p.rails[rail] = MISSILE.reload * stats.reload;
        p.missiles -= 1;
        const tg = p.lock >= 1 ? p.target : null;
        launchMissile(p, tg, { speed: MISSILE.speed, turn: MISSILE.turn * stats.seeker, dmg: MISSILE.dmg * stats.dmg, life: MISSILE.life, kind: 'player' });
        p.lock = tg ? 0.5 : 0;
        return;
      }
      const sp = SPECIALS[run.special];
      if (p.spT > 0) return;
      if (p.special <= 0) return say(`Out of ${sp.name}`, '#c9d1d9', 1.2);
      if (sp.bomb) {
        p.special -= 1;
        p.spT = 0.4;
        const mesh = new THREE.Mesh(G('bomb', () => cyl(0.6, 0.6, 3, 6)), P(0x4a4f55));
        entityGroup.add(mesh);
        bombs.push({ pos: p.pos.clone().addScaledVector(p.up, -2.5), vel: p.vel.clone().addScaledVector(p.up, -8), life: 30, mesh, blast: sp.blast, dmg: sp.dmg * stats.dmg, cluster: sp.cluster || 0 });
        shake(0.07);
        audio.play('flare');
      } else if (sp.screen) {
        flakScreen(sp);
      } else if (sp.rail) {
        fireRail(sp);
      } else if (sp.emp) {
        empBurst(sp);
      } else if (sp.drones) {
        launchDrones(sp);
      } else if (sp.cloak) {
        startCloak(sp);
      } else if (sp.rockets) {
        const n = Math.min(3, p.special);
        p.special -= n;
        p.spT = 0.45;
        tmpV2.crossVectors(p.up, p.fwd).normalize();
        for (let i = 0; i < n; i++) {
          const mesh = new THREE.Mesh(missileGeo, missileMat);
          entityGroup.add(mesh);
          const dir = p.fwd.clone().add(V((rand() - 0.5) * 0.02, (rand() - 0.5) * 0.02, (rand() - 0.5) * 0.02)).normalize();
          const at = p.pos.clone().addScaledVector(tmpV2, (i - 1) * 3).addScaledVector(p.up, -1.5);
          bombs.push({ pos: at, vel: dir.multiplyScalar(720).add(p.vel), life: 4, mesh, rocket: true, blast: sp.blast, dmg: sp.dmg * stats.dmg });
          launchSmoke(p, at, false);
        }
        shake(0.16);
        audio.play('missile');
      } else if (sp.locks > 1) {
        const ready = p.locks.filter((l) => l.p >= 1);
        if (!ready.length) return say('No lock', '#c9d1d9', 0.8);
        for (const l of ready.slice(0, p.special)) {
          launchMissile(p, l.u, { speed: sp.speed, turn: sp.turn * stats.seeker, dmg: sp.dmg * stats.dmg, life: 6, kind: 'player' });
          p.special -= 1;
        }
        p.locks = [];
        p.spT = 2.2 * stats.reload;
      } else {
        const tg = p.lock >= 1 ? p.target : null;
        if (!tg) return say('No lock', '#c9d1d9', 0.8);
        launchMissile(p, tg, { speed: sp.speed, turn: sp.turn * stats.seeker, dmg: sp.dmg * stats.dmg, life: Math.max(5, (sp.range / sp.speed) * 1.3), kind: 'player', blast: sp.blast || 0 });
        p.special -= 1;
        p.lock = 0;
        p.spT = (sp.speed > 800 || sp.blast ? 2.4 : 1.2) * stats.reload;
      }
    }
    function playerFlares() {
      if (!player || !player.alive) return;
      if (player.flares < 1) return say('Flares recharging', '#c9d1d9', 1);
      player.flares -= 1;
      dropFlares(player);
      shake(0.05);
      audio.play('flare');
    }
    /** Flak screen: shells burst all round the jet, killing incoming missiles and hurting fighters close by. */
    function flakScreen(sp) {
      const p = player;
      p.special -= 1;
      p.spT = 3;
      const R = sp.screen;
      let downed = 0;
      for (const m of missiles) {
        if (m.dead || m.team === 'blue' || m.pos.distanceTo(p.pos) > R) continue;
        m.dead = true;
        flak(m.pos);
        downed++;
      }
      for (const u of units) {
        if (u.kind !== 'air' || u.team !== 'red' || !u.alive || u.dying) continue;
        const d = u.pos.distanceTo(p.pos);
        if (d < R) damage(u, sp.dmg * stats.dmg * (1 - (d / R) * 0.5), p, 'flak', u.pos);
      }
      for (let i = 0; i < 16; i++) {
        const off = V(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize().multiplyScalar(90 + rand() * (R - 90));
        later(rand() * 0.45, () => flak(off.add(player.pos)));
      }
      sortie.fired += 1;
      shake(0.25);
      audio.play('boom');
      say(downed ? `Flak screen: ${downed} missile${downed > 1 ? 's' : ''} down` : 'Flak screen', '#ffd166', 1.4);
    }

    /** Railgun: an instant slug down the nose (or at a target within 4° of it) through everything in line. */
    function fireRail(sp) {
      const p = player;
      p.special -= 1;
      p.spT = 1.6 * stats.reload;
      const dir = p.fwd.clone();
      const tg = p.target;
      if (tg) {
        tmpV.subVectors(tg.pos, p.pos);
        const d = tmpV.length();
        tmpV.normalize();
        if (d < sp.rail && Math.acos(clamp(p.fwd.dot(tmpV), -1, 1)) < 0.07) dir.copy(tmpV);
      }
      const from = p.pos.clone().addScaledVector(dir, 10);
      let len = sp.rail;
      for (let d = 40; d < sp.rail; d += 40) {
        tmpV2.copy(from).addScaledVector(dir, d);
        if (tmpV2.y < groundAt(tmpV2.x, tmpV2.z)) {
          len = d;
          break;
        }
      }
      const to = from.clone().addScaledVector(dir, len);
      let hits = 0;
      for (const u of units) {
        if (!u.alive || u.dying || u.team !== 'red') continue;
        if (segDist(from, to, u.pos) > u.radius + 10) continue;
        // Like missiles, one slug never takes a whole fighter.
        const dmg = u.kind === 'air' ? Math.min(sp.dmg * stats.dmg, u.maxHp * 0.7) : sp.dmg * stats.dmg;
        damage(u, dmg, p, 'rail', u.pos);
        fire.add(u.pos.x, u.pos.y, u.pos.z, 0, 0, 0, 0.3, 8, 30, 0.6, 1, 1, 1);
        hits++;
      }
      if (len < sp.rail) explosion(to, 0.5);
      railRings(from, dir, len, sp.rail);
      const mesh = new THREE.Mesh(G('beam', () => cyl(1, 1, 1, 6).translate(0, 0, 0.5)), railMat);
      mesh.position.copy(from);
      mesh.quaternion.setFromUnitVectors(LOCAL_FWD, dir);
      mesh.scale.set(1.2, 1.2, len);
      mesh.frustumCulled = false;
      entityGroup.add(mesh);
      beams.push({ mesh, t: 0 });
      shake(0.4);
      sortie.fired += 1;
      sortie.hits += hits;
      audio.play('missile');
    }
    /** Rings of sparks wound down the slug's path, spiralling round it and widening as they fade. */
    function railRings(from, dir, len, range) {
      const a1 = V().crossVectors(dir, Math.abs(dir.y) < 0.9 ? UP : V(1, 0, 0)).normalize();
      const a2 = V().crossVectors(dir, a1);
      for (let d = 0; d < len; d += 45) {
        const near = 1 - d / range;
        const n = d < 100 ? 14 : 8;
        for (let i = 0; i < n; i++) {
          const a = d * 0.02 + (i / n) * Math.PI * 2;
          const ox = Math.cos(a);
          const oy = Math.sin(a);
          const nx = a1.x * ox + a2.x * oy;
          const ny = a1.y * ox + a2.y * oy;
          const nz = a1.z * ox + a2.z * oy;
          const out = 4 + near * 7;
          fire.add(from.x + dir.x * d + nx * 1.6, from.y + dir.y * d + ny * 1.6, from.z + dir.z * d + nz * 1.6, nx * out + dir.x * 3, ny * out + dir.y * 3, nz * out + dir.z * 3, 0.4 + near * 0.45 + Math.random() * 0.1, 2.4, 0.8, 0.55, 1, 0.92, 0.95, 1.1);
        }
      }
      shock.add(from, 16, 0.3);
    }
    const railMat = keep(new THREE.MeshBasicMaterial({ color: 0x8ffcf0, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }));
    function updateBeams(dt) {
      for (const b of beams) {
        b.t += dt;
        const k = 1 - b.t / 0.35;
        b.mesh.scale.x = b.mesh.scale.y = 1.2 * Math.max(0.05, k);
        if (k <= 0) entityGroup.remove(b.mesh);
      }
      for (let i = beams.length - 1; i >= 0; i--) if (beams[i].t >= 0.35) beams.splice(i, 1);
    }

    /** EMP burst: every hostile missile in range loses guidance; enemy weapons in range go quiet. */
    function empBurst(sp) {
      const p = player;
      p.special -= 1;
      p.spT = 4;
      let fried = 0;
      for (const m of missiles) {
        if (m.dead || m.team === 'blue' || m.pos.distanceTo(p.pos) > sp.emp) continue;
        m.target = null;
        m.life = Math.min(m.life, 1.2);
        fried++;
      }
      let silenced = 0;
      for (const u of units) {
        if (u.team !== 'red' || !u.alive || u.dying || u.pos.distanceTo(p.pos) > sp.emp) continue;
        u.stunT = simTime + sp.stun;
        if (u.ai) u.ai.lock = 0;
        damage(u, sp.dmg * stats.dmg, p, 'emp', u.pos);
        silenced++;
      }
      shock.add(p.pos, sp.emp, 0.7);
      shock.add(p.pos, sp.emp * 0.5, 0.45);
      sortie.empFlash = 1;
      shake(0.45);
      sortie.fired += 1;
      audio.play('boom');
      say(`EMP: ${silenced} silenced${fried ? `, ${fried} missile${fried > 1 ? 's' : ''} lost` : ''}`, '#8ffcf0', 1.6);
    }

    /** Drones: two attack drones that fly with the wing until their batteries run out. */
    function launchDrones(sp) {
      const p = player;
      if (units.filter((u) => u.type === 'drone' && u.alive && !u.dying).length >= 4) return say('Four drones already up', '#c9d1d9', 1);
      p.special -= 1;
      p.spT = 2;
      tmpV2.crossVectors(p.up, p.fwd).normalize();
      for (let i = 0; i < sp.drones; i++) {
        sortie.drones = (sortie.drones || 0) + 1;
        const pos = p.pos.clone().addScaledVector(tmpV2, (i ? -1 : 1) * 22).addScaledVector(p.up, -8).addScaledVector(p.fwd, 15);
        const u = spawnAir('drone', 'blue', pos, p.fwd, { name: `Drone ${sortie.drones}`, skill: 0.7, accent: FACTIONS.lyrae.ink });
        u.speed = Math.max(u.speed, p.speed);
        u.expire = simTime + sp.life * (owns('stock') ? 1.5 : 1);
      }
      audio.play('missile');
      shake(0.08);
      say('Drones away', '#8ffcf0', 1.2);
    }

    /** Stealth field: for a few seconds nothing can see the jet: locks break and missiles lose it. */
    function startCloak(sp) {
      const p = player;
      p.special -= 1;
      p.spT = sp.cloak + 2;
      p.cloakT = simTime + sp.cloak;
      for (const m of missiles) if (m.target === p) m.target = null;
      for (const u of units) if (u.team === 'red' && u.ai) u.ai.lock = 0;
      cloakLook(true);
      shake(0.12);
      later(sp.cloak, () => cloakLook(false));
      audio.play('lock');
      say('Stealth field', '#8ffcf0', 1.2);
    }
    // Cloaked, the jet is a screen-door ghost: a thin stipple with bright bands rippling over it.
    const cloakMat = keep(
      new THREE.ShaderMaterial({
        uniforms: fxU,
        vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: `uniform float time; varying vec3 vW; ${STIPPLE}
          void main(){ float band = 0.5 + 0.5 * sin(vW.y * 1.6 + vW.x * 0.5 + vW.z * 0.3 - time * 9.0);
            STIPPLE_CUT(0.1 + 0.32 * band * band) gl_FragColor = vec4(mix(vec3(0.37, 0.95, 0.88), vec3(1.0), band * 0.4), 1.0); }`,
      }),
    );
    function cloakLook(on) {
      if (!player || !player.mesh) return;
      player.mesh.traverse((o) => {
        if (!o.isMesh || o === vapourCone || o === lexVortex || o.parent === playerPlumes[0] || o.parent === playerPlumes[1]) return;
        if (on && !o.userData.visibleMat) {
          o.userData.visibleMat = o.material;
          o.material = cloakMat;
        } else if (!on && o.userData.visibleMat) {
          o.material = o.userData.visibleMat;
          delete o.userData.visibleMat;
        }
      });
    }

    /** Where a bomb dropped now would land (for the impact marker). */
    function bombImpact() {
      const p = player.pos.clone().addScaledVector(player.up, -2.5);
      const v = player.vel.clone().addScaledVector(player.up, -8);
      for (let i = 0; i < 600; i++) {
        v.y -= 60 * 0.05;
        p.addScaledVector(v, 0.05);
        if (p.y <= groundAt(p.x, p.z)) return p;
      }
      return null;
    }

    /** Debug/test autopilot: no terrain on the line to a ground target, short of the last 150 m. */
    function clearShot(u, tg) {
      if (!tg || tg.kind === 'air') return true;
      const n = Math.ceil(u.pos.distanceTo(tg.pos) / 100);
      for (let i = 1; i < n; i++) {
        const f = i / n;
        if ((1 - f) * u.pos.distanceTo(tg.pos) < 150) break;
        if (groundAt(lerp(u.pos.x, tg.pos.x, f), lerp(u.pos.z, tg.pos.z, f)) > lerp(u.pos.y, tg.pos.y, f)) return false;
      }
      return true;
    }
    /** Debug/test autopilot: chase the selected target and fire when locked. */
    function autopilotSteer() {
      const u = player;
      player.weapon = 'msl';
      if (!u.target || !u.target.isTarget) {
        // The test pilot goes for the objectives.
        let best = null;
        for (const t of units) if (targetable(t) && t.isTarget && (!best || t.pos.distanceTo(u.pos) < best.pos.distanceTo(u.pos))) best = t;
        if (best && best !== u.target) {
          u.target = best;
          u.lock = 0;
        }
      }
      const tg = u.target;
      const dir = V();
      let boost = false;
      if (tg) {
        const d = tg.pos.distanceTo(u.pos);
        dir.copy(tg.pos).addScaledVector(tg.vel, clamp(d / 900, 0, 1.5)).sub(u.pos);
        if (tg.kind === 'part' && tg.pos.y > 300 && d < 420) u.apBreak = 2.5;
        if (u.apBreak > 0) {
          // Don't fly into the boss: break up and away for a moment.
          u.apBreak -= 1 / 60;
          dir.subVectors(u.pos, tg.pos).setY(0).normalize().add(V(0, 0.5, 0));
        } else if (tg.pos.y - groundAt(tg.pos.x, tg.pos.z) < 300) {
          // Ground target (even on a high plateau): dive in from about 3 km, fire, then run out
          // and come round again.
          const flat = Math.hypot(dir.x, dir.z);
          if (u.apExtend && flat > 3000) u.apExtend = false;
          else if (!u.apExtend && flat < 1300) u.apExtend = true;
          // Run out 60 degrees off the line, so each pass comes in from a new bearing: a ridge
          // that masks the target from one side doesn't from another.
          if (u.apExtend) dir.set((-dir.x - dir.z * 1.73) / (2 * flat), clamp((1000 - u.pos.y + tg.pos.y) / 1500, -0.3, 0.4), (-dir.z + dir.x * 1.73) / (2 * flat));
        }
        boost = d > 3000;
      } else if (sortie.escortee && sortie.escortee.alive) {
        dir.subVectors(sortie.escortee.pos, u.pos).add(V(0, 300, 0));
      } else dir.set(-u.pos.x, 1600 - u.pos.y, -u.pos.z);
      dir.normalize();
      avoidGround(u, dir);
      return { dir, boost };
    }

    // ================================================================ sortie building
    function findLand(r, near = null, spread = 8000) {
      // Low, gentle ground first; in mountain country, anything not too steep.
      for (let i = 0; i < 400; i++) {
        const rough = i >= 200;
        const x = near ? near.x + (r() * 2 - 1) * spread : (r() * 2 - 1) * 7500;
        const z = near ? near.z + (r() * 2 - 1) * spread : (r() * 2 - 1) * 7500;
        const y = landAt(x, z);
        if (y < 15 || y > (rough ? 1300 : 420) || Math.abs(x) > 8000 || Math.abs(z) > 8000) continue;
        const slope = Math.abs(landAt(x + 60, z) - y) + Math.abs(landAt(x, z + 60) - y);
        if (slope < (rough ? 110 : 60)) return { x, z };
      }
      return null;
    }
    /** The lowest safe altitude along a line: base, or 450 m over the highest ground on it. */
    function clearAlt(a, b, base) {
      let top = 0;
      for (let i = 0; i <= 32; i++) top = Math.max(top, groundAt(lerp(a.x, b.x, i / 32), lerp(a.z, b.z, i / 32)));
      return Math.max(base, top + 450);
    }
    /** A straight stretch of open water for ships to steam along. */
    function findSeaLane(r, length) {
      let best = null;
      let bestBad = Infinity;
      for (let i = 0; i < 120; i++) {
        const x = (r() * 2 - 1) * 5000;
        const z = (r() * 2 - 1) * 5000;
        const a = r() * Math.PI * 2;
        const dir = V(Math.sin(a), 0, Math.cos(a));
        let bad = 0;
        for (let k = -2; k <= 12; k++) {
          const px = x + (dir.x * length * k) / 10;
          const pz = z + (dir.z * length * k) / 10;
          for (const off of [-260, 0, 260]) {
            const ox = px + dir.z * off;
            const oz = pz - dir.x * off;
            if (landAt(ox, oz) > -25 || !openWaterAt(ox, oz)) bad += 1;
          }
          if (Math.abs(px) > 8600 || Math.abs(pz) > 8600) bad += 1;
        }
        if (bad < bestBad) {
          bestBad = bad;
          best = { x, z, dir, heading: a, bad };
          if (!bad) break;
        }
      }
      return best;
    }

    function enemySkill(extra = 0) {
      return clamp(0.15 + run.act * 0.14 + sortie.threat * 0.05 + extra, 0, 1);
    }
    /** A group of fighters some way off, heading in. */
    function spawnFlight(type, n, center, opts = {}) {
      const dir = (opts.dir || V(-center.x, 0, -center.z)).clone().normalize();
      const side = V().crossVectors(UP, dir).normalize();
      const out = [];
      for (let i = 0; i < n; i++) {
        const row = Math.floor((i + 1) / 2);
        const pos = center.clone().addScaledVector(side, (i % 2 ? 1 : -1) * row * 90).addScaledVector(dir, -row * 70);
        pos.y = Math.max(pos.y, groundAt(pos.x, pos.z) + 500);
        const u = spawnAir(type, 'red', pos, dir, { skill: enemySkill(opts.skill || 0), isTarget: !!opts.isTarget, ...(opts.extra || {}) });
        out.push(u);
      }
      return out;
    }
    /** A point `dist` from the centre, `angle` radians round from the player's start (south),
     *  so Math.PI is the far (north) edge. */
    function edgePoint(angle, dist = 7600, alt = 1700) {
      return V(-Math.sin(angle) * dist, alt, -Math.cos(angle) * dist);
    }
    const aliveCount = (list) => list.filter((u) => u.alive && !u.dying).length;

    function hireWingmen() {
      run.wingmen.forEach((w, i) => {
        const side = i === 0 ? 1 : -1;
        const pos = player.pos.clone().add(V(side * 70, -10, -50 - i * 20));
        const u = spawnAir('wing', 'blue', pos, player.fwd, { name: w.name, skill: 0.75, hp: AIR.wing.hp * (stats.wingTrain ? 2 : 1) });
        u.wingIndex = i;
        sortie.wings.push(u);
      });
    }

    function startSortie(card) {
      clearWorld();
      simTime = 0;
      stats = computeStats();
      const th = THEATRES[run.act];
      const r = rng(card.seed);
      const storm = card.mod === 'storm';
      const pads = [];
      let cityAt = null;
      if (card.type === 'intercept') {
        cityAt = { x: (r() * 2 - 1) * 2500, z: -4200 };
        pads.push({ x: cityAt.x, z: cityAt.z, rad: 1100, flat: 22 });
      }
      let spec = card.terrain || pickTerrain(card.type, card.seed, run.act);
      buildTerrain(card.seed, th, spec, pads);
      if (NAVAL.has(card.type) && spec.mix) {
        // The convoy needs a long stretch of open water; if the blend took it, drop the blend.
        const lane = findSeaLane(rng(card.seed + 7), 5000);
        if (!lane || lane.bad > 3) {
          spec = { ...spec, mix: null };
          buildTerrain(card.seed, th, spec, pads);
        }
      }
      card.terrain = spec;
      const weather = card.weatherId && WEATHER_TYPES[card.weatherId] ? { id: card.weatherId, ...WEATHER_TYPES[card.weatherId] } : pickWeather(spec, card.seed, storm);
      applyTheatre(th, storm, biomeOf(spec), weather);
      buildClouds(card.seed + 1, weather);

      const contract = CONTRACTS[card.type];
      sortie = {
        card,
        type: card.type,
        terrain: spec,
        contract,
        threat: card.threat,
        storm,
        mist: (MIST_BY_BIOME[spec.biome || 'temperate'] ?? 1) * (storm ? 1.3 : 1),
        status: 'active',
        time: 0,
        msgs: [],
        radio: null,
        damageTaken: 0,
        flash: 0,
        earned: 0,
        bounties: 0,
        kills: 0,
        outside: 0,
        flak: [],
        warn: 0,
        endT: 0,
        fired: 0,
        hits: 0,
        mout: { lost: 0, ground: 0, expired: 0 },
        taken: {}, // damage to the player by weapon (debug) // why player missiles missed (debug)
        escortee: null,
        wings: [],
        timers: [],
        objective: () => [],
        update: () => {},
      };
      // The player and any wingmen start at the south edge, heading north.
      const start = V(0, 1600, -7600);
      start.y = clearAlt(start, V(0, 0, -3500), 1600);
      player = spawnAir('wing', 'blue', start, V(0, 0, 1), { player: true, name: 'You', hp: stats.maxHp, speed: 250 });
      player.hp = clamp(run.hp, 1, stats.maxHp);
      Object.assign(player, { missiles: stats.missiles, rails: [0, 0], special: stats.specialAmmo, spT: 0, cloakT: 0, flares: stats.flares, flareT: 0, weapon: 'msl', target: null, lock: 0, locks: [], gunT: 0, pitchRate: 0, rollRate: 0, yawRate: 0, pull: 0, throttle: CRUISE_THROTTLE, braking: false, zones: freshZones(stats.maxHp - player.hp), zoneT: {} });
      player.radius = 9;
      hireWingmen();
      if (cityAt) {
        const city = cityMesh(card.seed, spec.biome, cityAt.x, 22, cityAt.z);
        city.position.set(cityAt.x, 22, cityAt.z);
        entityGroup.add(city);
      }
      const reinforce = card.mod === 'reinforced' ? 1.5 : 1;
      radio('Lantern', contract.text);
      BUILDERS[card.type](r, reinforce, cityAt);
      const sites = units.filter((u) => u.kind === 'ground' && !u.ship && u.isTarget).map((u) => [u.pos.x, u.pos.z]);
      if (cityAt) sites.push([cityAt.x, cityAt.z]);
      sortie.details = buildDetails(card.seed, th, sites);
      if (card.mod === 'ace') {
        let spawned = false;
        const base = sortie.update;
        sortie.update = (dt) => {
          base(dt);
          if (!spawned && sortie.time > 40) {
            spawned = true;
            const name = pick(r, ACE_NAMES);
            spawnFlight('ace', 1, edgePoint(Math.PI + (r() - 0.5) * 2), { skill: 0.25, extra: { name, bounty: 700 } });
            radio('Lantern', `Contact: the ace ${name} just entered the area. Big bounty on that one.`);
          }
        };
      }
    }

    const BUILDERS = {
      sweep(r, reinforce) {
        const total = Math.round((3 + sortie.threat * 2 + run.act * 2) * reinforce);
        const first = Math.ceil(total * 0.6);
        const talonP = 0.2 + run.act * 0.2;
        const mix = (n) => Array.from({ length: n }, () => (r() < talonP ? 'talon' : 'kite'));
        const wave = (n, angle) => {
          const kinds = mix(n);
          const c = edgePoint(angle, 6800, 1500 + r() * 900);
          let out = [];
          for (const k of ['kite', 'talon']) {
            const m = kinds.filter((x) => x === k).length;
            if (m) out = out.concat(spawnFlight(k, m, k === 'talon' ? c.clone().add(V(160, 140, -120)) : c, { isTarget: true }));
          }
          return out;
        };
        let foes = wave(first, Math.PI + (r() - 0.5) * 0.8);
        let second = false;
        sortie.update = () => {
          if (!second && (aliveCount(foes) <= 1 || sortie.time > 100)) {
            second = true;
            foes = foes.concat(wave(total - first, Math.PI * (r() < 0.5 ? 0.6 : 1.4)));
            radio('Lantern', 'More fighters inbound. Weapons free.');
          }
          if (second && aliveCount(foes) === 0) winSortie('Airspace clear');
        };
        sortie.objective = () => [`Enemy fighters down  ${foes.filter((f) => f.hp <= 0).length}/${total}`];
      },

      intercept(r, reinforce, cityAt) {
        const total = Math.round((2 + sortie.threat + run.act) * reinforce);
        const city = V(cityAt.x, 900, cityAt.z);
        const bombers = [];
        const launch = (n, angle) => {
          const c = edgePoint(angle, 7800, 1300 + r() * 500);
          c.y = clearAlt(c, city, c.y);
          const dir = V().subVectors(city, c).setY(0).normalize();
          const side = V().crossVectors(UP, dir).normalize();
          for (let i = 0; i < n; i++) {
            const pos = c.clone().addScaledVector(side, (i - (n - 1) / 2) * 220).addScaledVector(dir, -Math.abs(i - (n - 1) / 2) * 150);
            const wp = city.clone().addScaledVector(side, (i - (n - 1) / 2) * 120).setY(clearAlt(c, city, 900));
            const b = spawnAir('whale', 'red', pos, dir, { skill: enemySkill(), isTarget: true, route: [wp] });
            bombers.push(b);
          }
          const esc = 1 + Math.floor(sortie.threat / 2) + run.act;
          spawnFlight('kite', esc, c.clone().add(V(0, 300, 0)).addScaledVector(dir, 200), { dir });
        };
        const firstN = Math.ceil(total / 2);
        launch(firstN, Math.PI + (r() - 0.5) * 0.6);
        let second = false;
        let hits = 0;
        sortie.onArrive = (u) => {
          if (u.type !== 'whale' || !u.alive) return;
          u.isTarget = false;
          u.bounty = 0;
          hits += 1;
          for (let i = 0; i < 5; i++) explosion(V(cityAt.x + (r() - 0.5) * 600, 40, cityAt.z + (r() - 0.5) * 600), 2);
          say(`A bomber hit the harbour (${hits}/2)`, '#ff6b6b', 4);
          if (hits >= 2) failSortie('The harbour was bombed');
          else radio('Lantern', 'Harbour hit! One more and it’s over. Stop them!');
        };
        sortie.update = () => {
          if (!second && sortie.time > 38) {
            second = true;
            launch(total - firstN, Math.PI + (r() < 0.5 ? -1 : 1) * (0.9 + r() * 0.4));
            radio('Lantern', 'Second bomber group on radar, different heading.');
          }
          // Bombers that dropped and flew off leave the area.
          for (const b of bombers) if (b.alive && !b.isTarget && (Math.abs(b.pos.x) > ARENA || Math.abs(b.pos.z) > ARENA)) removeUnit(b);
          if (second && !bombers.some((b) => b.alive && b.isTarget)) winSortie(hits ? 'Harbour damaged, but holding' : 'Every bomber stopped');
        };
        sortie.objective = () => [`Bombers down  ${bombers.filter((b) => b.hp <= 0).length}/${total}`, `Harbour hits  ${hits}/2`];
      },

      strike(r, reinforce) {
        const n = 2 + sortie.threat;
        const targets = [];
        for (let i = 0; i < n; i++) {
          const spot = findLand(r) || { x: (r() * 2 - 1) * 5000, z: (r() * 2 - 1) * 5000 };
          targets.push(spawnGround(r() < 0.5 ? 'radar' : 'depot', spot.x, spot.z, { isTarget: true }));
          const ring = Math.round((1 + (r() < 0.3 + 0.2 * sortie.threat ? 1 : 0) + (run.act > 0 ? 1 : 0)) * reinforce);
          for (let k = 0; k < ring; k++) {
            const a = r() * Math.PI * 2;
            const d = 180 + r() * 260;
            const type = k === 0 && r() < 0.45 + sortie.threat * 0.15 ? 'sam' : 'aa';
            spawnGround(type, spot.x + Math.cos(a) * d, spot.z + Math.sin(a) * d, { skill: enemySkill() });
          }
        }
        const cap = Math.round((1 + run.act + (sortie.threat > 2 ? 1 : 0)) * reinforce);
        spawnFlight('kite', cap, edgePoint(Math.PI, 5000, 2000));
        let second = false;
        sortie.update = () => {
          if (!second && sortie.time > 70 && sortie.threat > 1) {
            second = true;
            spawnFlight(run.act > 0 ? 'talon' : 'kite', 2, edgePoint(Math.PI + (r() - 0.5) * 2, 7000, 1800));
            radio('Lantern', 'Interceptors scrambling to cover the sites.');
          }
          if (!targets.some((t) => t.alive)) winSortie('All targets destroyed');
        };
        sortie.objective = () => [`Marked targets  ${targets.filter((t) => !t.alive).length}/${n}`];
      },

      escort(r) {
        const route = [];
        const x0 = (r() * 2 - 1) * 1500;
        route.push(V(x0 + (r() - 0.5) * 4000, 1300, -2500), V(x0 + (r() - 0.5) * 4000, 1300, 2500), V(x0, 1300, 7600));
        const from = V(x0, 1300, -6900);
        // Fly the legs high enough to clear any mountains on them.
        route.forEach((wp, i) => (wp.y = clearAlt(i ? route[i - 1] : from, wp, 1300)));
        from.y = route[0].y;
        const courier = spawnAir('courier', 'blue', from, V(0, 0, 1), { route, name: 'Courier' });
        sortie.escortee = courier;
        let next = 8;
        let waves = 0;
        const maxWaves = 4 + sortie.threat + run.act;
        sortie.onArrive = (u) => {
          if (u === courier && u.alive) winSortie('The courier made it');
        };
        sortie.update = () => {
          if (sortie.time > next && waves < maxWaves) {
            waves += 1;
            next = sortie.time + 24 - sortie.threat * 2;
            const a = courier.pos.z > 0 ? Math.PI + (r() - 0.5) * 2.2 : (r() < 0.5 ? 1 : -1) * (1.2 + r() * 0.8);
            const c = courier.pos.clone().add(edgePoint(a, 5200, 0)).setY(1500 + r() * 700);
            c.x = clamp(c.x, -8500, 8500);
            c.z = clamp(c.z, -8500, 8500);
            const n = 2 + Math.floor((sortie.threat + run.act) / 2);
            spawnFlight(waves > 3 && r() < 0.5 ? 'talon' : 'kite', n, c, { dir: V().subVectors(courier.pos, c) });
            if (waves === 1) radio('Lantern', 'Fighters closing on the courier. Keep them off it.');
          }
          if (!courier.alive && sortie.status === 'active') failSortie('The courier was shot down');
        };
        sortie.objective = () => [`Courier hull  ${Math.max(0, Math.round((courier.hp / courier.maxHp) * 100))}%`, `Distance left  ${(Math.max(0, 7600 - courier.pos.z) / 1000).toFixed(1)} km`];
      },

      shipping(r, reinforce) {
        const lane = findSeaLane(r, 5000);
        const nf = Math.round((2 + sortie.threat) * Math.min(reinforce, 1.25));
        const ships = [];
        const side = V().crossVectors(UP, lane.dir).normalize();
        for (let i = 0; i < nf; i++) {
          const p = V(lane.x, 0, lane.z).addScaledVector(lane.dir, -i * 260);
          ships.push(spawnGround('freighter', p.x, p.z, { heading: lane.heading, speed: 10, isTarget: true }));
        }
        const nc = Math.round((1 + Math.floor(sortie.threat / 2) + (run.act > 0 ? 1 : 0)) * reinforce);
        for (let i = 0; i < nc; i++) {
          const p = V(lane.x, 0, lane.z).addScaledVector(lane.dir, -((i * 1.7) % nf) * 260 + 120).addScaledVector(side, (i % 2 ? 1 : -1) * 200);
          spawnGround('corvette', p.x, p.z, { heading: lane.heading, speed: 10, skill: enemySkill() });
        }
        spawnFlight('kite', Math.round((1 + run.act) * reinforce), V(lane.x, 2000, lane.z).addScaledVector(lane.dir, 800), { dir: lane.dir });
        const limit = 300;
        sortie.update = () => {
          if (!ships.some((s) => s.alive)) winSortie('Convoy sunk');
          else if (sortie.time > limit) failSortie('The convoy escaped');
        };
        sortie.objective = () => [`Freighters sunk  ${ships.filter((s) => !s.alive).length}/${nf}`, `Convoy escapes in  ${kit.formatTime(limit - sortie.time)}`];
      },

      bounty(r, reinforce) {
        const name = pick(r, ACE_NAMES);
        const c = edgePoint(Math.PI + (r() - 0.5) * 1.2, 7200, 2200);
        const [ace] = spawnFlight('ace', 1, c, { isTarget: true, skill: 0.3, extra: { name, hp: 380 + run.act * 140, flares: 3 + run.act, bounty: 600 + run.act * 300 } });
        spawnFlight('talon', Math.round((1 + Math.floor(sortie.threat / 2) + run.act) * reinforce), c.clone().add(V(0, -150, 0)));
        spawnFlight('kite', Math.round(1 + sortie.threat * reinforce), edgePoint(Math.PI * 0.7, 6000, 1600));
        sortie.update = () => {
          if (!ace.alive) winSortie(`${name} is down`);
        };
        later(7, () => radio(name, pick(r, ['Another merc? I’ll add you to the list.', 'You’re flying into my sky now.', 'Let’s see if you’re worth the bounty they put on me.'])));
        sortie.objective = () => [`Shoot down ${name}`, ace.alive ? `${name}'s hull  ${Math.round((ace.hp / ace.maxHp) * 100)}%` : `${name} destroyed`];
      },

      leviathan(r) {
        const mesh = leviathanMesh();
        entityGroup.add(mesh);
        const boss = { mesh, vel: V(), angle: 0, radius: 3600, alt: 1900, speed: 70, sink: 0 };
        sortie.boss = boss;
        const place = (dt) => {
          boss.angle += (boss.speed / boss.radius) * dt;
          const a = boss.angle;
          mesh.position.set(Math.cos(a) * boss.radius, boss.alt - boss.sink, Math.sin(a) * boss.radius + 1500);
          tmpV.set(-Math.sin(a), -boss.sink * 0.0004, Math.cos(a)).normalize();
          boss.vel.copy(tmpV).multiplyScalar(boss.speed);
          tmpV2.crossVectors(UP, tmpV).normalize();
          tmpV3.crossVectors(tmpV, tmpV2);
          tmpM.makeBasis(tmpV2, tmpV3, tmpV);
          mesh.quaternion.setFromRotationMatrix(tmpM);
          tmpQ.setFromAxisAngle(LOCAL_FWD, 0.12 + boss.sink * 0.0012);
          mesh.quaternion.multiply(tmpQ);
        };
        place(0);
        mesh.updateMatrixWorld();
        const engines = [[-30, -24], [30, -24], [-58, -18], [58, -18]].map(([x, z], i) =>
          spawnPart(boss, 'engine', V(x, -4, z), { mesh: engineMesh(), name: `Engine ${i + 1}`, hp: 420, radius: 15, bounty: 250, isTarget: true }),
        );
        for (const [x, y, z] of [[-18, 8, 18], [18, 8, 18], [-48, 6, -6], [48, 6, -6], [0, 10, -12], [0, -5, 12]]) {
          spawnPart(boss, 'turret', V(x, y, z), { mesh: turretMesh(), name: 'Flak turret', hp: 120, radius: 8, bounty: 90, skill: 0.6 });
        }
        let nextWave = 25;
        let fall = false;
        sortie.update = (dt) => {
          place(dt);
          if (!fall && !engines.some((e) => e.alive)) {
            fall = true;
            boss.speed = 50;
            winSortie('The Leviathan is going down');
            radio('Lantern', 'All engines out! It’s falling — get clear!');
          }
          if (fall) {
            boss.sink += dt * 70;
            if (rand() < dt * 6) explosion(V(mesh.position.x + (rand() - 0.5) * 140, mesh.position.y, mesh.position.z + (rand() - 0.5) * 140), 2.2);
            const under = groundAt(mesh.position.x, mesh.position.z);
            if (mesh.position.y < under + 5 && !boss.down) {
              boss.down = true;
              if (under < 1) splash(mesh.position, 6);
              explosion(mesh.position, 4);
              mesh.visible = false;
            }
          } else if (sortie.time > nextWave) {
            nextWave = sortie.time + 40;
            if (units.filter((u) => u.alive && u.team === 'red' && u.kind === 'air').length < 6) spawnFlight('kite', 2, edgePoint(r() * Math.PI * 2, 7000, 2200));
          }
          // Flying into the fortress itself (its delta planform, about 6 m thick).
          if (player && player.alive && mesh.visible) {
            tmpV.copy(player.pos).sub(mesh.position).applyQuaternion(tmpQ.copy(mesh.quaternion).invert());
            const ax = Math.abs(tmpV.x);
            const lead = ax < 10 ? 38 : 38 - ((ax - 10) * 52) / 75;
            const hump = ax < 14 && tmpV.y < 10 && tmpV.y > -4 && Math.abs(tmpV.z - 6) < 34;
            if ((ax < 85 && tmpV.y > -4 && tmpV.y < 7 && tmpV.z < lead && tmpV.z > -30) || hump) {
              player.hp = 0;
              playerDown('Collided with the Leviathan');
            }
          }
        };
        spawnFlight('kite', 2, edgePoint(Math.PI, 6000, 2200));
        sortie.objective = () => [`Engines destroyed  ${engines.filter((e) => !e.alive).length}/4`];
      },

      bastion(r) {
        const lane = findSeaLane(r, 2500);
        const mesh = bastionMesh();
        mesh.position.set(lane.x, 0, lane.z);
        mesh.rotation.y = lane.heading;
        entityGroup.add(mesh);
        const boss = { mesh, vel: V(), speed: 7, dir: lane.dir, sink: 0 };
        sortie.boss = boss;
        mesh.updateMatrixWorld();
        const launchers = [[-9, 50], [9, 50], [-9, -62], [9, -62]].map(([x, z], i) =>
          spawnPart(boss, 'launcher', V(x, 13.5, z), { mesh: launcherMesh(), name: `Launcher ${i + 1}`, hp: 300, radius: 10, bounty: 300, isTarget: true, skill: 0.6 }),
        );
        for (const [x, z] of [[-12, 85], [12, 85], [-12, -85], [12, -85], [-12, 10], [12, 10]]) spawnPart(boss, 'turret', V(x, 12, z), { mesh: turretMesh(), name: 'Flak turret', hp: 140, radius: 8, bounty: 90, skill: 0.6 });
        const bridge = spawnPart(boss, 'bridge', V(0, 22, -20), { mesh: new THREE.Object3D(), name: 'Bridge', hp: 1000, radius: 20, bounty: 800, isTarget: true, shielded: () => launchers.some((l) => l.alive) });
        const side = V().crossVectors(UP, lane.dir).normalize();
        for (const s of [-1, 1]) {
          const p = V(lane.x, 0, lane.z).addScaledVector(side, s * 420).addScaledVector(lane.dir, 150);
          spawnGround('corvette', p.x, p.z, { heading: lane.heading, speed: 7, skill: 0.6 });
        }
        let nextWave = 30;
        let exposed = false;
        sortie.update = (dt) => {
          mesh.position.addScaledVector(boss.dir, boss.speed * dt);
          boss.vel.copy(boss.dir).multiplyScalar(boss.speed);
          if (!exposed && !launchers.some((l) => l.alive)) {
            exposed = true;
            radio('Lantern', 'Launchers are down. The bridge is exposed — hit it!');
          }
          if (!bridge.alive) {
            if (sortie.status === 'active') {
              winSortie('The Bastion is sinking');
              boss.speed = 2;
            }
            boss.sink += dt;
            mesh.position.y = -boss.sink * 6;
            mesh.rotation.z = boss.sink * 0.05;
            if (rand() < dt * 5) explosion(V().copy(mesh.position).addScaledVector(boss.dir, (rand() - 0.5) * 180).setY(10), 2);
          } else if (sortie.time > nextWave) {
            nextWave = sortie.time + 45;
            if (units.filter((u) => u.alive && u.team === 'red' && u.kind === 'air').length < 5) spawnFlight(run.act > 0 ? 'talon' : 'kite', 2, edgePoint(r() * Math.PI * 2, 7000, 2000));
          }
        };
        spawnFlight('kite', 2, V(lane.x, 2000, lane.z).addScaledVector(lane.dir, 600), { dir: lane.dir });
        sortie.objective = () => (exposed ? [`Sink the Bastion: bridge  ${Math.round((bridge.hp / bridge.maxHp) * 100)}%`] : [`Launchers destroyed  ${launchers.filter((l) => !l.alive).length}/4`, 'The bridge is shielded until they’re gone']);
      },

      wraith(r) {
        const c = edgePoint(Math.PI, 7000, 2600);
        const [wraith] = spawnFlight('ace', 1, c, { isTarget: true, extra: { name: 'Wraith', hp: 1200, skill: 1, flares: 10, bounty: 2000, accent: 0xf8f9fa } });
        wraith.skill = 1;
        wraith.turn = 1.6;
        wraith.cruise = 285;
        const wings = spawnFlight('ace', 2, c.clone().add(V(0, -100, -200)), { extra: { hp: 320, bounty: 700 } });
        wings[0].name = 'Gallows';
        wings[1].name = 'Pike';
        wings.forEach((w) => (w.skill = 0.9));
        let called = false;
        sortie.update = () => {
          if (!called && wraith.alive && wraith.hp < wraith.maxHp * 0.5) {
            called = true;
            spawnFlight('talon', 4, edgePoint(r() * Math.PI * 2, 6000, 2000));
            radio('Wraith', 'All units, converge on me. This one doesn’t leave.');
          }
          if (!wraith.alive) winSortie('Wraith is down. The Combine is finished');
        };
        later(7, () => radio('Wraith', 'So you’re the merc who keeps costing us. Let’s finish this.'));
        sortie.objective = () => [wraith.alive ? `Wraith's hull  ${Math.round((wraith.hp / wraith.maxHp) * 100)}%` : 'Wraith destroyed', `Escort aces  ${2 - aliveCount(wings)}/2`];
      },
    };

    /** Run fn after t seconds of sortie time. */
    function later(t, fn) {
      sortie.timers.push({ t: sortie.time + t, fn });
    }
    function runTimers() {
      const due = sortie.timers.filter((x) => sortie.time >= x.t);
      if (!due.length) return;
      sortie.timers = sortie.timers.filter((x) => sortie.time < x.t);
      for (const x of due) x.fn();
    }

    function winSortie(text) {
      if (!sortie || sortie.status !== 'active') return;
      sortie.status = 'won';
      sortie.endT = sortie.boss ? 6 : 3.5;
      say(text, '#7cf0a8', 4);
      if (!CONTRACTS[sortie.type].boss) radio('Lantern', 'Contract complete. Good work — RTB.');
    }
    function failSortie(reason) {
      if (!sortie || sortie.status !== 'active') return;
      sortie.status = 'failed';
      sortie.failReason = reason;
      sortie.endT = 3.5;
      say(`Contract failed: ${reason}`, '#ff6b6b', 4);
    }

    function updateFlak(dt) {
      for (const f of sortie.flak) {
        f.t -= dt;
        if (f.t > 0) continue;
        flak(f.p);
        for (const u of units) {
          if (!u.alive || u.dying || u.team !== 'blue' || u.kind !== 'air') continue;
          const d = u.pos.distanceTo(f.p);
          if (d < 70) damage(u, 11 * (1 - d / 70) + 3, null, 'flak', f.p);
        }
      }
      sortie.flak = sortie.flak.filter((f) => f.t > 0);
    }

    // ================================================================ HUD
    // The HUD takes the manufacturer's colour (see setHouse); warnings stay amber, threats red.
    let HUD_MAIN = '#9fe9ff';
    let HUD_RGB = '159,233,255';
    let HUD_RADIO = '#d8f4ff';
    const HUD_RED = '#ff5466';
    const HUD_BLUE = '#a0a8ff';
    let HUD_AMBER = '#ffc44d';
    /** A manufacturer's mark on the HUD, `size` pixels square, its top left at x, y. */
    function hudMark(id, x, y, size, color) {
      hg.save();
      hg.translate(x, y);
      hg.scale(size / 100, size / 100);
      hg.strokeStyle = 'rgba(2,10,24,0.72)';
      hg.lineWidth = 2.2 / (size / 100);
      for (const d of MARKS[id]) hg.stroke(new Path2D(d));
      drawMark(hg, id, color);
      hg.restore();
    }
    const proj = V();
    /** World point → CSS pixels on the HUD canvas, or null if behind the camera. */
    function toScreen(p, w, hh) {
      proj.copy(p).project(camera);
      if (proj.z > 1 || proj.z < -1) return null;
      return { x: (proj.x * 0.5 + 0.5) * w, y: (-proj.y * 0.5 + 0.5) * hh };
    }
    // The HUD's airframe outline, seen from above with the nose up, in units of half its size.
    // Drawn back to front: tail, wings, body, nose.
    const OUTLINE = {
      tail: [[-0.13, 0.5], [-0.46, 0.82], [-0.46, 0.96], [0.46, 0.96], [0.46, 0.82], [0.13, 0.5]],
      lwing: [[-0.1, -0.2], [-0.9, 0.32], [-0.9, 0.46], [-0.12, 0.42]],
      rwing: [[0.1, -0.2], [0.9, 0.32], [0.9, 0.46], [0.12, 0.42]],
      body: [[-0.1, -0.42], [0.1, -0.42], [0.14, 0.1], [0.13, 0.82], [-0.13, 0.82], [-0.14, 0.1]],
      nose: [[0, -1], [0.08, -0.7], [0.1, -0.42], [-0.1, -0.42], [-0.08, -0.7]],
    };
    const RAIL_AT = [-0.56, 0.56]; // the missile rails, under each wing
    function drawAirframe(p, cx, cy, S) {
      const k = S / 2;
      hg.save();
      hg.lineJoin = 'round';
      for (const [id, pts] of Object.entries(OUTLINE)) {
        const f = clamp(p.zones[id] / (stats.maxHp * ZONES[id]), 0, 1);
        const flash = simTime - (p.zoneT[id] ?? -9) < 0.6 && Math.floor(simTime * 10) % 2 === 0;
        hg.fillStyle = flash ? 'rgba(255,255,255,0.9)' : f < 0.34 ? `rgba(${HUD_RGB},0.42)` : f < 0.67 ? 'rgba(255,209,102,0.7)' : 'rgba(255,93,93,0.85)';
        hg.strokeStyle = 'rgba(232,242,250,0.75)';
        hg.lineWidth = 1.2;
        hg.beginPath();
        pts.forEach(([x, y], i) => (i ? hg.lineTo(cx + x * k, cy + y * k) : hg.moveTo(cx + x * k, cy + y * k)));
        hg.closePath();
        hg.fill();
        hg.stroke();
      }
      // The two rails: each missile fills from the tail up as it reloads, solid when ready.
      const reload = MISSILE.reload * stats.reload;
      const mw = Math.max(4, S * 0.07);
      const top = cy - k * 0.12;
      const len = k * 0.66;
      p.rails.forEach((t, i) => {
        const x = cx + RAIL_AT[i] * k - mw / 2;
        const fill = p.missiles > 0 ? clamp(1 - t / reload, 0, 1) : 0;
        const ready = fill >= 1;
        hg.fillStyle = 'rgba(0,0,0,0.45)';
        hg.fillRect(x, top, mw, len);
        hg.fillStyle = ready ? HUD_MAIN : HUD_AMBER;
        hg.fillRect(x, top + len * (1 - fill), mw, len * fill);
        // Nose cone and fins.
        hg.beginPath();
        hg.moveTo(x, top);
        hg.lineTo(x + mw / 2, top - mw * 1.3);
        hg.lineTo(x + mw, top);
        hg.closePath();
        hg.fillStyle = ready ? HUD_MAIN : 'rgba(0,0,0,0.45)';
        hg.fill();
        hg.strokeStyle = ready ? HUD_MAIN : 'rgba(232,242,250,0.8)';
        hg.lineWidth = 1;
        hg.strokeRect(x + 0.5, top + 0.5, mw - 1, len - 1);
        hg.beginPath();
        hg.moveTo(x - mw * 0.6, top + len);
        hg.lineTo(x, top + len - mw * 1.4);
        hg.moveTo(x + mw * 1.6, top + len);
        hg.lineTo(x + mw, top + len - mw * 1.4);
        hg.stroke();
      });
      hg.restore();
    }
    // The stencil font for markings painted on the jets (see decalAtlas): 5×7 pixels, capitals
    // only. Each glyph is seven rows, five bits a row (16 is the leftmost pixel).
    const GLYPHS = {
      ' ': [0, 0, 0, 0, 0, 0, 0],
      A: [31, 17, 17, 31, 17, 17, 17],
      B: [30, 17, 17, 30, 17, 17, 30],
      C: [31, 16, 16, 16, 16, 16, 31],
      D: [30, 17, 17, 17, 17, 17, 30],
      E: [31, 16, 16, 30, 16, 16, 31],
      F: [31, 16, 16, 30, 16, 16, 16],
      G: [31, 16, 16, 23, 17, 17, 31],
      H: [17, 17, 17, 31, 17, 17, 17],
      I: [31, 4, 4, 4, 4, 4, 31],
      J: [1, 1, 1, 1, 1, 17, 31],
      K: [17, 18, 20, 24, 20, 18, 17],
      L: [16, 16, 16, 16, 16, 16, 31],
      M: [17, 27, 21, 21, 17, 17, 17],
      N: [17, 25, 21, 19, 17, 17, 17],
      O: [31, 17, 17, 17, 17, 17, 31],
      P: [31, 17, 17, 31, 16, 16, 16],
      Q: [31, 17, 17, 17, 21, 18, 13],
      R: [31, 17, 17, 31, 20, 18, 17],
      S: [15, 16, 16, 14, 1, 1, 30],
      T: [31, 4, 4, 4, 4, 4, 4],
      U: [17, 17, 17, 17, 17, 17, 31],
      V: [17, 17, 17, 17, 17, 10, 4],
      W: [17, 17, 17, 21, 21, 21, 10],
      X: [17, 17, 10, 4, 10, 17, 17],
      Y: [17, 17, 10, 4, 4, 4, 4],
      Z: [31, 1, 2, 4, 8, 16, 31],
      0: [31, 17, 19, 21, 25, 17, 31],
      1: [4, 12, 4, 4, 4, 4, 14],
      2: [31, 1, 1, 31, 16, 16, 31],
      3: [31, 1, 1, 15, 1, 1, 31],
      4: [17, 17, 17, 31, 1, 1, 1],
      5: [31, 16, 16, 31, 1, 1, 31],
      6: [31, 16, 16, 31, 17, 17, 31],
      7: [31, 1, 1, 2, 4, 4, 4],
      8: [31, 17, 17, 31, 17, 17, 31],
      9: [31, 17, 17, 31, 1, 1, 31],
      '.': [0, 0, 0, 0, 0, 0, 4],
      ',': [0, 0, 0, 0, 0, 4, 8],
      ':': [0, 0, 4, 0, 0, 4, 0],
      ';': [0, 0, 4, 0, 0, 4, 8],
      "'": [4, 4, 8, 0, 0, 0, 0],
      '"': [10, 10, 0, 0, 0, 0, 0],
      '!': [4, 4, 4, 4, 4, 0, 4],
      '?': [31, 1, 1, 7, 4, 0, 4],
      '-': [0, 0, 0, 14, 0, 0, 0],
      '+': [0, 4, 4, 31, 4, 4, 0],
      '=': [0, 0, 31, 0, 31, 0, 0],
      '/': [1, 1, 2, 4, 8, 16, 16],
      '%': [25, 26, 2, 4, 8, 11, 19],
      '(': [2, 4, 8, 8, 8, 4, 2],
      ')': [8, 4, 2, 2, 2, 4, 8],
      '<': [2, 4, 8, 16, 8, 4, 2],
      '>': [8, 4, 2, 1, 2, 4, 8],
      '#': [10, 31, 10, 10, 31, 10, 0],
      '*': [0, 21, 14, 31, 14, 21, 0],
      _: [0, 0, 0, 0, 0, 0, 31],
      '&': [12, 18, 20, 8, 21, 18, 13],
      '·': [0, 0, 0, 4, 0, 0, 0],
      '…': [0, 0, 0, 0, 0, 0, 21],
      '×': [0, 17, 10, 4, 10, 17, 0],
      '°': [14, 10, 14, 0, 0, 0, 0],
      '▶': [16, 24, 28, 30, 28, 24, 16],
      '↑': [4, 14, 21, 4, 4, 4, 4],
      '↓': [4, 4, 4, 4, 21, 14, 4],
      '→': [0, 4, 2, 31, 2, 4, 0],
      '←': [0, 4, 8, 31, 8, 4, 0],
    };
    /** Width in pixels of HUD text at a nominal font size (11 px a glyph unit at size 12). */
    const textWidth = (text, size) => VT.layout(text).w * (size / 11);
    /** HUD text in Contrail's type, with a dark outline; y is the baseline. Weight 800 and over is bold. */
    function hudText(text, x, y, color, size = 12, align = 'left', weight = 600) {
      const str = String(text);
      if (!str) return;
      const u = size / 11;
      const wide = textWidth(str, size);
      const x0 = Math.round(align === 'center' ? x - wide / 2 : align === 'right' ? x - wide : x);
      const p = VT.path(str, u);
      const sw = Math.max(1.25, u * (weight >= 800 ? 1.3 : 0.95));
      hg.save();
      hg.translate(x0, Math.round(y));
      hg.lineCap = 'square';
      hg.lineJoin = 'miter';
      hg.strokeStyle = 'rgba(2,10,24,0.72)';
      hg.lineWidth = sw + 2.2;
      hg.stroke(p);
      hg.strokeStyle = color;
      hg.lineWidth = sw;
      hg.stroke(p);
      hg.restore();
    }
    function bar(x, y, w, hh, frac, color, label) {
      hg.fillStyle = 'rgba(0,0,0,0.4)';
      hg.fillRect(x, y, w, hh);
      hg.fillStyle = color;
      hg.fillRect(x, y, w * clamp(frac, 0, 1), hh);
      hg.strokeStyle = 'rgba(255,255,255,0.35)';
      hg.lineWidth = 1;
      hg.strokeRect(x + 0.5, y + 0.5, w - 1, hh - 1);
      if (label) hudText(label, x, y - 4, '#e8f2fa', 11);
    }

    function drawHud() {
      const w = app.clientWidth;
      const hh = app.clientHeight;
      hg.clearRect(0, 0, w, hh);
      if (state !== 'flying' && state !== 'paused') return;
      if (!sortie || !player) return;
      const small = w < 700;
      const p = player;
      // An EMP burst washes the view; the stealth field tints its edges.
      if (sortie.empFlash > 0) {
        hg.fillStyle = `rgba(111,242,223,${(0.22 * sortie.empFlash).toFixed(3)})`;
        hg.fillRect(0, 0, w, hh);
      }
      if (p.cloakT > simTime) {
        const vg = hg.createRadialGradient(w / 2, hh / 2, Math.min(w, hh) * 0.35, w / 2, hh / 2, Math.max(w, hh) * 0.7);
        vg.addColorStop(0, 'rgba(94,242,224,0)');
        vg.addColorStop(1, 'rgba(94,242,224,0.28)');
        hg.fillStyle = vg;
        hg.fillRect(0, 0, w, hh);
      }
      hg.lineWidth = 1.5;

      // Contacts.
      const lockSet = new Map(p.locks.map((l) => [l.u, l.p]));
      for (const u of units) {
        if (!u.alive || u.dying || u === p) continue;
        const d = u.pos.distanceTo(p.pos);
        if (d > 12000) continue;
        const s = toScreen(u.pos, w, hh);
        if (!s) continue;
        if (u.team === 'blue') {
          hg.strokeStyle = HUD_BLUE;
          hg.beginPath();
          hg.moveTo(s.x, s.y - 7);
          hg.lineTo(s.x + 6, s.y + 4);
          hg.lineTo(s.x - 6, s.y + 4);
          hg.closePath();
          hg.stroke();
          if (d < 6000) hudText(u.name, s.x, s.y + 17, HUD_BLUE, 10, 'center');
          continue;
        }
        if (u.kind === 'part' && d > 4500) continue;
        const sel = u === p.target;
        const shielded = u.shielded && u.shielded();
        const col = shielded ? '#8a949e' : u.isTarget ? HUD_RED : '#ff9b9b';
        const size = clamp(900 / Math.max(d, 1) * (u.radius / 3), 7, 34);
        hg.strokeStyle = col;
        hg.lineWidth = sel ? 2 : 1.2;
        hg.strokeRect(s.x - size, s.y - size, size * 2, size * 2);
        if (u.isTarget) hudText('TGT', s.x - size, s.y - size - 4, col, 10);
        if (sel || d < 2500) hudText(u.kind === 'air' && d < 4000 ? u.name : '', s.x + size + 4, s.y - 2, col, 10);
        if (sel) {
          hudText(`${(d / 1000).toFixed(1)} km`, s.x + size + 4, s.y + 11, col, 10);
          // Gun lead pipper.
          if (u.kind === 'air' && d < 1300) {
            const t = d / BULLET_SPEED;
            const lead = toScreen(tmpV.copy(u.pos).addScaledVector(u.vel, t).addScaledVector(p.vel, -t), w, hh);
            if (lead) {
              hg.strokeStyle = HUD_MAIN;
              hg.lineWidth = 1.5;
              hg.beginPath();
              hg.arc(lead.x, lead.y, 9, 0, Math.PI * 2);
              hg.stroke();
              hg.beginPath();
              hg.arc(lead.x, lead.y, 1.5, 0, Math.PI * 2);
              hg.fillStyle = HUD_MAIN;
              hg.fill();
            }
          }
        }
        // Lock diamonds.
        const lp = sel && p.lock > 0 ? p.lock : lockSet.get(u) || 0;
        if (lp > 0) {
          const locked = lp >= 1;
          const r = locked ? size + 7 : size + 7 + (1 - lp) * 40;
          hg.strokeStyle = locked ? HUD_RED : HUD_AMBER;
          hg.lineWidth = locked ? 2.4 : 1.5;
          hg.beginPath();
          hg.moveTo(s.x, s.y - r);
          hg.lineTo(s.x + r, s.y);
          hg.lineTo(s.x, s.y + r);
          hg.lineTo(s.x - r, s.y);
          hg.closePath();
          hg.stroke();
          if (locked && Math.floor(simTime * 6) % 2) hudText('LOCK', s.x, s.y + r + 13, HUD_RED, 11, 'center', 700);
        }
      }

      // Arrow towards an off-screen target.
      if (p.target && p.target.alive) {
        const s = toScreen(p.target.pos, w, hh);
        const on = s && s.x > 0 && s.x < w && s.y > 0 && s.y < hh;
        if (!on) {
          tmpV.copy(p.target.pos).applyMatrix4(camera.matrixWorldInverse);
          const a = Math.atan2(-tmpV.y, tmpV.x);
          const cx = w / 2 + Math.cos(a) * Math.min(w, hh) * 0.3;
          const cy = hh / 2 + Math.sin(a) * Math.min(w, hh) * 0.3;
          hg.save();
          hg.translate(cx, cy);
          hg.rotate(a);
          hg.fillStyle = p.target.isTarget ? HUD_RED : '#ff9b9b';
          hg.beginPath();
          hg.moveTo(14, 0);
          hg.lineTo(-6, -9);
          hg.lineTo(-6, 9);
          hg.closePath();
          hg.fill();
          hg.restore();
        }
      }

      // Bomb impact marker.
      if (p.weapon === 'sp' && SPECIALS[run.special].bomb && p.alive) {
        const hit = bombImpact();
        const s = hit && toScreen(hit, w, hh);
        if (s) {
          hg.strokeStyle = HUD_AMBER;
          hg.lineWidth = 1.5;
          hg.beginPath();
          hg.arc(s.x, s.y, 12, 0, Math.PI * 2);
          hg.moveTo(s.x - 18, s.y);
          hg.lineTo(s.x + 18, s.y);
          hg.moveTo(s.x, s.y - 18);
          hg.lineTo(s.x, s.y + 18);
          hg.stroke();
        }
      }

      // Horizon line, so you can tell which way is up with nothing levelling the wings.
      // Any point level with the camera projects onto the horizon, whatever its distance.
      if (p.alive && Math.abs(camFwd.y) < 0.97) {
        const hd = tmpV2.set(camFwd.x, 0, camFwd.z).normalize();
        const c = toScreen(tmpV.copy(camera.position).addScaledVector(hd, 1000), w, hh);
        const r = c && toScreen(tmpV.copy(camera.position).addScaledVector(hd, 1000).add(V(-hd.z, 0, hd.x).multiplyScalar(300)), w, hh);
        const g = r && toScreen(tmpV.copy(camera.position).addScaledVector(hd, 1000).add(V(0, -300, 0)), w, hh);
        if (g) {
          let dx = r.x - c.x;
          let dy = r.y - c.y;
          const len = Math.hypot(dx, dy) || 1;
          dx /= len;
          dy /= len;
          // Ticks point at the ground: upside down, they point up the screen.
          let nx = -dy;
          let ny = dx;
          if (nx * (g.x - c.x) + ny * (g.y - c.y) < 0) {
            nx = -nx;
            ny = -ny;
          }
          const gap = small ? 34 : 50;
          const seg = small ? 46 : 80;
          hg.strokeStyle = `rgba(${HUD_RGB},0.6)`;
          hg.lineWidth = 1.5;
          hg.beginPath();
          for (const sgn of [-1, 1]) {
            const ax = c.x + dx * gap * sgn;
            const ay = c.y + dy * gap * sgn;
            const bx2 = c.x + dx * (gap + seg) * sgn;
            const by2 = c.y + dy * (gap + seg) * sgn;
            hg.moveTo(ax, ay);
            hg.lineTo(bx2, by2);
            hg.lineTo(bx2 + nx * 7, by2 + ny * 7);
          }
          hg.stroke();
        }
      }

      // Nose marker.
      if (p.alive) {
        const nose = toScreen(tmpV.copy(p.pos).addScaledVector(p.fwd, 1500), w, hh);
        if (nose) {
          hg.strokeStyle = HUD_MAIN;
          hg.lineWidth = 1.5;
          hg.beginPath();
          hg.moveTo(nose.x - 16, nose.y);
          hg.lineTo(nose.x - 6, nose.y);
          hg.moveTo(nose.x + 6, nose.y);
          hg.lineTo(nose.x + 16, nose.y);
          hg.moveTo(nose.x, nose.y - 6);
          hg.lineTo(nose.x, nose.y - 12);
          hg.stroke();
          hg.beginPath();
          hg.arc(nose.x, nose.y, 3, 0, Math.PI * 2);
          hg.stroke();
          // Swarm/lock cone reminder for multi-lock weapons.
          const lp = lockParams();
          if (lp && lp.locks > 1 && p.weapon === 'sp') {
            hg.strokeStyle = 'rgba(255,209,102,0.35)';
            const rad = Math.tan(lp.cone) / Math.tan((camera.fov * Math.PI) / 360) * (hh / 2);
            hg.beginPath();
            hg.arc(nose.x, nose.y, Math.min(rad, hh * 0.45), 0, Math.PI * 2);
            hg.stroke();
          }
        }
      }

      // Flight path marker: where the jet is actually going (it lags the nose in hard turns).
      if (p.alive) {
        const fp = toScreen(tmpV.copy(p.pos).addScaledVector(p.path, 1500), w, hh);
        if (fp) {
          hg.strokeStyle = p.stalled ? HUD_RED : HUD_MAIN;
          hg.lineWidth = 1.5;
          hg.beginPath();
          hg.arc(fp.x, fp.y, 5, 0, Math.PI * 2);
          hg.moveTo(fp.x - 13, fp.y);
          hg.lineTo(fp.x - 5, fp.y);
          hg.moveTo(fp.x + 5, fp.y);
          hg.lineTo(fp.x + 13, fp.y);
          hg.moveTo(fp.x, fp.y - 5);
          hg.lineTo(fp.x, fp.y - 10);
          hg.stroke();
        }
        if (p.stalled) hudText('STALL', w / 2, hh / 2 + 70, Math.floor(simTime * 4) % 2 ? HUD_RED : '#ffffff', 16, 'center', 800);
        else if (p.speed < stats.stallSpeed * 1.35) hudText('LOW SPEED', w / 2, hh / 2 + 70, HUD_AMBER, 13, 'center', 700);
      }
      // Aim point: the mouse puts it where you want to go, and the nose marker follows it.
      if (p.alive) {
        const at = toScreen(tmpV.copy(p.pos).addScaledVector(aim.dir, 1500), w, hh);
        if (at) {
          hg.strokeStyle = 'rgba(255,255,255,0.85)';
          hg.lineWidth = 1.5;
          hg.beginPath();
          hg.arc(at.x, at.y, 10, 0, Math.PI * 2);
          hg.stroke();
          hg.fillStyle = 'rgba(255,255,255,0.85)';
          hg.fillRect(at.x - 1, at.y - 1, 2, 2);
        }
      }

      // Speed and altitude.
      const alt = Math.round(p.pos.y);
      const spd = Math.round(p.speed * 3.6);
      const midY = hh / 2;
      hudText(`${spd}`, w / 2 - (small ? 90 : 150), midY + 4, HUD_MAIN, 15, 'right', 700);
      hudText('KM/H', w / 2 - (small ? 90 : 150), midY + 18, HUD_MAIN, 9, 'right');
      // Throttle gauge: a vertical bar beside the speed, with the afterburner zone marked.
      const tx = w / 2 - (small ? 90 : 150) + 8;
      const th = 64;
      const ty = midY - th / 2;
      hg.fillStyle = 'rgba(0,0,0,0.4)';
      hg.fillRect(tx, ty, 5, th);
      hg.fillStyle = p.boosting ? HUD_BLUE : p.throttle > AB_ZONE ? HUD_AMBER : HUD_MAIN;
      hg.fillRect(tx, ty + th * (1 - p.throttle), 5, th * p.throttle);
      hg.strokeStyle = 'rgba(255,255,255,0.45)';
      hg.lineWidth = 1;
      hg.strokeRect(tx + 0.5, ty + 0.5, 4, th - 1);
      hg.beginPath();
      hg.moveTo(tx - 2, ty + th * (1 - AB_ZONE) + 0.5);
      hg.lineTo(tx + 7, ty + th * (1 - AB_ZONE) + 0.5);
      hg.stroke();
      const thrLabel = p.braking ? 'AIRBRAKE' : p.boosting ? 'AFTERBURNER' : `THR ${Math.round((p.throttle / AB_ZONE) * 100)}%`;
      hudText(thrLabel, w / 2 - (small ? 90 : 150), midY + 31, p.braking ? HUD_AMBER : HUD_MAIN, 9, 'right');
      // The corner speed: lit while the jet is near it, where it turns best.
      const corner = Math.round((stats.corner * 3.6) / 10) * 10;
      const atCorner = Math.abs(p.speed - stats.corner) < stats.corner * 0.08;
      hudText(`BEST TURN ${corner}`, w / 2 - (small ? 90 : 150), midY + 44, atCorner ? HUD_BLUE : `rgba(${HUD_RGB},0.55)`, 9, 'right', atCorner ? 700 : 400);
      hudText(`${alt}`, w / 2 + (small ? 90 : 150), midY + 4, HUD_MAIN, 15, 'left', 700);
      hudText('ALT M', w / 2 + (small ? 90 : 150), midY + 18, HUD_MAIN, 9, 'left');

      // Radar (bottom left).
      const R = small ? 56 : 74;
      const rx = 16 + R;
      const ry = hh - 16 - R;
      const range = 7000;
      hg.fillStyle = 'rgba(4, 14, 30, 0.6)';
      hg.beginPath();
      hg.arc(rx, ry, R, 0, Math.PI * 2);
      hg.fill();
      hg.strokeStyle = `rgba(${HUD_RGB},0.45)`;
      hg.lineWidth = 1;
      hg.beginPath();
      hg.arc(rx, ry, R, 0, Math.PI * 2);
      hg.arc(rx, ry, R / 2, 0, Math.PI * 2);
      hg.stroke();
      const heading = Math.atan2(p.fwd.x, p.fwd.z);
      const hc = Math.cos(heading);
      const hs = Math.sin(heading);
      /** Rotate so the nose points up the radar; the plane's right is screen right. */
      const radarXY = (pos) => {
        const dx = pos.x - p.pos.x;
        const dz = pos.z - p.pos.z;
        return { x: -(dx * hc - dz * hs) / range, y: -(dx * hs + dz * hc) / range };
      };
      const toRadar = (pos) => {
        let { x, y } = radarXY(pos);
        const m = Math.hypot(x, y);
        if (m > 1) {
          x /= m;
          y /= m;
        }
        return { x: rx + x * R, y: ry + y * R, edge: m > 1 };
      };
      // Area boundary, clipped to the scope.
      hg.save();
      hg.beginPath();
      hg.arc(rx, ry, R, 0, Math.PI * 2);
      hg.clip();
      hg.strokeStyle = 'rgba(255,93,93,0.5)';
      hg.beginPath();
      [V(-ARENA, 0, -ARENA), V(ARENA, 0, -ARENA), V(ARENA, 0, ARENA), V(-ARENA, 0, ARENA)].forEach((c, i) => {
        const q = radarXY(c);
        if (i) hg.lineTo(rx + q.x * R, ry + q.y * R);
        else hg.moveTo(rx + q.x * R, ry + q.y * R);
      });
      hg.closePath();
      hg.stroke();
      hg.restore();
      for (const u of units) {
        if (!u.alive || u.dying || u === p) continue;
        const q = toRadar(u.pos);
        hg.fillStyle = u.team === 'blue' ? HUD_BLUE : u.isTarget ? HUD_RED : '#ff9b9b';
        const sz = u.kind === 'air' ? 3 : 2.5;
        if (u.kind === 'air') {
          hg.beginPath();
          hg.arc(q.x, q.y, sz, 0, Math.PI * 2);
          hg.fill();
        } else hg.fillRect(q.x - sz, q.y - sz, sz * 2, sz * 2);
        if (u === p.target) {
          hg.strokeStyle = '#fff';
          hg.strokeRect(q.x - 5, q.y - 5, 10, 10);
        }
      }
      for (const m of missiles) {
        if (m.dead || m.team === 'blue') continue;
        const q = toRadar(m.pos);
        if (q.edge) continue;
        hg.fillStyle = '#ffffff';
        hg.fillRect(q.x - 1.5, q.y - 1.5, 3, 3);
      }
      hg.fillStyle = HUD_MAIN;
      hg.beginPath();
      hg.moveTo(rx, ry - 6);
      hg.lineTo(rx + 4, ry + 4);
      hg.lineTo(rx - 4, ry + 4);
      hg.closePath();
      hg.fill();

      // Weapons and hull (bottom right): the airframe outline, damage by section, with the two
      // missile rails under the wings refilling; the counts beside it.
      const S = small ? 78 : 108;
      const acx = w - 18 - S / 2;
      const acy = hh - 22 - S / 2;
      drawAirframe(p, acx, acy, S);
      const tx2 = acx - S / 2 - 12;
      let by = acy - S / 2 + 8;
      const af = AIRFRAMES[run.airframe];
      const sp = SPECIALS[run.special];
      const sel = (on) => (on ? HUD_MAIN : 'rgba(232,242,250,0.55)');
      // The manufacturer's mark and name over the airframe's.
      const maker = FACTIONS[af.faction];
      const makerW = textWidth(maker.name, 9);
      hudText(maker.name, tx2, by - 17, HUD_MAIN, 9, 'right');
      hudMark(af.faction, tx2 - makerW - 17, by - 28, 13, HUD_MAIN);
      hudText(af.name, tx2, by, '#e8f2fa', 11, 'right', 700);
      by += 18;
      hudText(`${p.weapon === 'msl' ? '▶ ' : ''}MSL ${String(p.missiles).padStart(3)}`, tx2, by, sel(p.weapon === 'msl'), 12, 'right');
      by += 16;
      hudText(`${p.weapon === 'sp' ? '▶ ' : ''}${p.spT > 0 ? '… ' : ''}${sp.short} ${String(p.special).padStart(3)}`, tx2, by, sel(p.weapon === 'sp'), 12, 'right');
      by += 16;
      if (p.cloakT > simTime) {
        hudText(`stealth ${(p.cloakT - simTime).toFixed(1)} s`, tx2 - 120, by - 16, HUD_MAIN, 11, 'right', 800);
      }
      const drones = units.filter((u) => u.type === 'drone' && u.alive && !u.dying);
      if (drones.length) hudText(`drones ${drones.length} · ${Math.ceil(Math.max(...drones.map((u) => u.expire)) - simTime)} s`, tx2 - 120, by, HUD_BLUE, 11, 'right');
      hudText(`FLR ${p.flares}/${stats.flares}`, tx2, by, p.flares ? 'rgba(232,242,250,0.8)' : HUD_AMBER, 12, 'right');
      by += 18;
      const hpFrac = p.hp / stats.maxHp;
      hudText(`HULL ${Math.ceil(hpFrac * 100)}%`, tx2, by, hpFrac > 0.5 ? HUD_MAIN : hpFrac > 0.25 ? HUD_AMBER : HUD_RED, 12, 'right', 700);

      if (state === 'flying' && !pointerLocked() && canvas.requestPointerLock) {
        hudText('Click the view to fly with the mouse', w / 2, hh - (small ? 150 : 110), HUD_AMBER, 12, 'center', 700);
      }

      // Objectives (top left) and score readouts.
      let oy = 92; // below the game's title bar
      hudText(sortie.contract.name.toUpperCase() + (sortie.storm ? '  · STORM' : ''), 16, oy, HUD_AMBER, 12, 'left', 700);
      for (const line of sortie.objective()) {
        oy += 17;
        hudText(line, 16, oy, '#e8f2fa', 12);
      }

      // Messages and radio (upper middle).
      let my = Math.max(70, hh * 0.2);
      for (const m of sortie.msgs) {
        hg.globalAlpha = clamp(m.t / 0.6, 0, 1);
        hudText(m.text, w / 2, my, m.color, 14, 'center', 700);
        hg.globalAlpha = 1;
        my += 20;
      }
      if (sortie.radio) {
        hg.globalAlpha = clamp(sortie.radio.t / 0.6, 0, 1);
        const text = `${sortie.radio.who}: ${sortie.radio.text}`;
        hudText(text, w / 2, hh - (small ? 150 : 34), HUD_RADIO, small ? 11 : 13, 'center', 500);
        hg.globalAlpha = 1;
      }

      // Warnings.
      const blink = Math.floor(simTime * 4) % 2 === 0;
      let wy = hh * 0.32;
      if (sortie.warn > 0 && blink && p.alive) {
        hudText('MISSILE', w / 2, wy, HUD_RED, 22, 'center', 800);
        wy += 28;
      }
      if (p.alive) {
        const ground = groundAt(p.pos.x, p.pos.z);
        const sink = -p.vel.y;
        if (p.pos.y - ground < 260 && sink > 0 && (p.pos.y - ground) / sink < 4 && blink) {
          hudText('PULL UP', w / 2, wy, HUD_AMBER, 22, 'center', 800);
          wy += 28;
        }
        if (sortie.outside > 0) {
          hudText(`RETURN TO THE AREA  ${Math.ceil(OUT_OF_AREA_TIME - sortie.outside)}`, w / 2, wy, HUD_AMBER, 18, 'center', 800);
          wy += 26;
        }
      }
      if (sortie.status === 'won') hudText('CONTRACT COMPLETE', w / 2, hh * 0.42, HUD_MAIN, 24, 'center', 800);
      else if (sortie.status === 'failed') hudText('CONTRACT FAILED', w / 2, hh * 0.42, HUD_RED, 24, 'center', 800);
      if (sortie.six && p.alive) hudText('BANDIT ON YOUR SIX', w / 2, wy, HUD_AMBER, 15, 'center', 800);
      if (!p.alive) hudText(sortie.downReason ? sortie.downReason.toUpperCase() : 'SHOT DOWN', w / 2, hh * 0.42, HUD_RED, 24, 'center', 800);

      damageEl.style.opacity = String(clamp(sortie.flash, 0, 1) * 0.85 + (hpFrac < 0.25 && p.alive ? 0.25 + 0.15 * Math.sin(simTime * 6) : 0));
    }

    // ================================================================ simulation step
    let pendingFire = false;
    let lastAlert = 0;
    function stepSim(dt) {
      simTime += dt;
      sortie.time += dt;
      runTimers();
      sortie.update(dt);
      const fireNow = pendingFire;
      pendingFire = false;
      flyPlayer(dt);
      playerWeapons(dt, fireNow);
      for (const u of units) {
        if (u === player || u.gone) continue;
        if (u.expire && simTime > u.expire && u.alive && !u.dying) {
          flak(u.pos); // a drone's battery runs out: it self-destructs
          removeUnit(u);
          continue;
        }
        if (u.stunT > simTime && u.kind === 'air' && rand() < dt * 8) fire.add(u.pos.x, u.pos.y, u.pos.z, (rand() - 0.5) * 30, (rand() - 0.5) * 30, (rand() - 0.5) * 30, 0.2, 3, 1, 0.45, 1, 0.95, 1);
        if (u.kind === 'air') thinkAir(u, dt);
        else thinkGround(u, dt);
      }
      updateBeams(dt);
      updateMissiles(dt);
      updateBullets(dt);
      updateBombs(dt);
      updateFlares(dt);
      updateFlak(dt);
      vapour(dt);
      lowPassFx(dt);
      fire.update(dt);
      smoke.update(dt);
      haze.update(dt);
      shock.update(dt);
      if (units.some((u) => u.gone)) units = units.filter((u) => !u.gone);
      // Warnings, messages and the end of the sortie.
      sortie.warn = player.alive && missiles.some((m) => !m.dead && m.target === player && m.pos.distanceTo(player.pos) < 3200) ? 1 : 0;
      // A fighter close behind and pointing at you.
      sortie.six = player.alive && units.some((u) => {
        if (u.kind !== 'air' || u.team !== 'red' || !u.alive || u.dying) return false;
        tmpV.subVectors(player.pos, u.pos);
        const d = tmpV.length();
        return d < 1100 && tmpV.dot(u.fwd) > d * 0.94 && tmpV.dot(player.fwd) > 0;
      });
      if (sortie.warn && simTime - lastAlert > 0.45) {
        lastAlert = simTime;
        audio.play('alert');
      }
      for (const m of sortie.msgs) m.t -= dt;
      sortie.msgs = sortie.msgs.filter((m) => m.t > 0);
      if (sortie.radio && (sortie.radio.t -= dt) <= 0) sortie.radio = null;
      sortie.flash = Math.max(0, sortie.flash - dt * 2.5);
      sortie.empFlash = Math.max(0, (sortie.empFlash || 0) - dt * 2);
      rumble(dt);
      if (godMode && player.alive) player.hp = stats.maxHp;
      if (!player.alive) {
        sortie.deadT = (sortie.deadT || 0) + dt;
        if (sortie.deadT > 3.4) finishSortie();
      } else if (sortie.status !== 'active') {
        sortie.endT -= dt;
        if (sortie.endT <= 0) finishSortie();
      }
    }
    let godMode = false;

    /** Wingtip vapour when pulling hard, and contrails up high. */
    function vapour(dt) {
      for (const u of units) {
        if (u.kind !== 'air' || !u.alive || u.dying) continue;
        u.vap = (u.vap || 0) + dt;
        if (u.vap < 0.04) continue;
        u.vap = 0;
        const s = u.mesh.scale.x;
        const pull = u === player ? u.pull > 0.74 : false;
        if (pull || u.pos.y > 2900) {
          tmpV2.crossVectors(u.up, u.fwd).normalize();
          const span = (AIR[u.type] && AIR[u.type].bomber ? 13 : 6) * s;
          for (const side of [-1, 1]) {
            const x = u.pos.x + tmpV2.x * span * side - u.fwd.x * 3 * s;
            const y = u.pos.y + tmpV2.y * span * side - u.fwd.y * 3 * s;
            const z = u.pos.z + tmpV2.z * span * side - u.fwd.z * 3 * s;
            smoke.add(x, y, z, 0, 0, 0, pull ? 0.9 : 3.5, 1.2 * s, (pull ? 4 : 10) * s, 1, 1, 1, pull ? 0.35 : 0.3, 0);
          }
        }
      }
    }

    // ================================================================ camera shake
    // Trauma: kicks add to it and it drains away, and the view shakes with its square, so small
    // kicks barely register and big ones rattle. Steady rumbles (the gun, the afterburner, a hard
    // pull, a stall, low flying, cloud) set a floor instead. The view turns and shifts on smooth
    // waves, not random jumps. The Camera shake option scales all of it, or turns it off.
    const SHAKE_SCALE = { off: 0, low: 0.4, full: 1 };
    const quake = { trauma: 0, floor: 0, t: 0 };
    const shake = (amount) => {
      quake.trauma = Math.min(1, quake.trauma + amount);
    };
    /** A blast at p shakes the view by its size and how close it is to the camera. */
    function shakeFrom(p, size) {
      if (!sortie || !player) return;
      const k = clamp(1 - p.distanceTo(camera.position) / (250 + 550 * size), 0, 1);
      if (k > 0) shake(size * k * k * 0.8);
    }
    function rumble(dt) {
      const p = player;
      let floor = 0;
      if (p.alive) {
        if (p.firing) floor = 0.24;
        if (p.boosting) floor = Math.max(floor, 0.2);
        if (p.pull > 0.74) floor = Math.max(floor, 0.1 + (p.pull - 0.74) * 0.8);
        if (p.stalled) floor = Math.max(floor, 0.32);
        const low = p.pos.y - groundAt(p.pos.x, p.pos.z);
        if (low < 80) floor = Math.max(floor, 0.16 * (1 - low / 80) * Math.min(1, p.speed / 300));
        floor = Math.max(floor, cloudDepthAt(p.pos) * 0.3);
        if (p.boosting && !p.wasBoosting) shake(0.15);
        p.wasBoosting = p.boosting;
      } else floor = 0.15;
      quake.floor = floor;
      quake.trauma = Math.max(0, quake.trauma - dt * 0.9);
    }
    const wave = (t, k) => Math.sin(t * 21.7 + k * 1.7) * 0.5 + Math.sin(t * 37.3 + k * 4.1) * 0.3 + Math.sin(t * 59.9 + k * 2.3) * 0.2;
    function applyShake(dt) {
      const s = Math.max(quake.trauma, quake.floor);
      const amt = s * s * (SHAKE_SCALE[prefs.shake] ?? 1);
      if (state === 'flying') quake.t += dt;
      if (amt < 0.0005) return;
      const t = quake.t;
      camera.rotateX(amt * 0.05 * wave(t, 1));
      camera.rotateY(amt * 0.05 * wave(t, 2));
      camera.rotateZ(amt * 0.07 * wave(t, 3));
      camera.position.addScaledVector(camUp, amt * 1.4 * wave(t * 0.8, 4));
    }


    // ================================================================ low-flying and speed effects
    // A stippled blob of shadow on the ground under your jet when you fly low; spray off the sea
    // and dust off the land when you skim it; a cone of vapour round the jet near its top speed or
    // in a hard pull at speed; and smoke trailing from it once it is badly hurt.
    const shadowU = { shadowAmt: { value: 0 } };
    const dropShadow = new THREE.Mesh(
      G('drop-shadow', () => new THREE.CircleGeometry(1, 18).rotateX(-Math.PI / 2)),
      keep(
        new THREE.ShaderMaterial({
          uniforms: shadowU,
          polygonOffset: true,
          polygonOffsetFactor: -4,
          polygonOffsetUnits: -8,
          vertexShader: 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: `uniform float shadowAmt; varying vec2 vP; ${STIPPLE}
            void main(){ STIPPLE_CUT(shadowAmt * (1.0 - smoothstep(0.4, 1.0, length(vP)))) gl_FragColor = vec4(0.07, 0.09, 0.08, 1.0); }`,
        }),
      ),
    );
    dropShadow.visible = false;
    scene.add(dropShadow);
    const coneU = { coneAmt: { value: 0 } };
    const vapourCone = new THREE.Mesh(
      G('vapour-cone', () => new THREE.CylinderGeometry(0.22, 1.0, 1.0, 32, 1, true).rotateX(Math.PI / 2)),
      keep(
        new THREE.ShaderMaterial({
          uniforms: { ...fxU, ...coneU },
          side: THREE.DoubleSide,
          vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: `uniform float coneAmt; uniform float time; varying vec3 vP; ${STIPPLE}
            void main(){
              float back = 0.5 - vP.z;
              float a = atan(vP.y, vP.x);
              // Ragged, flickering edge noise (no rotational spin)
              float n1 = sin(a * 7.0 + sin(time * 9.0) * 1.4) * 0.5 + sin(a * 17.0 - cos(time * 13.0) * 2.1) * 0.35 + sin(a * 31.0 + time * 5.0) * 0.15;
              float jitter = n1 * 0.11;
              // Tapered front lip and long, ragged trailing fade
              float frontEdge = smoothstep(0.02 + jitter * 0.6, 0.22 + jitter, back);
              float backEdge  = 1.0 - smoothstep(0.42 + jitter, 0.96 + jitter * 0.8, back);
              // Axial shock pulse flowing aft along the cone + radial vapour streaks
              float pulse = 0.86 + 0.14 * sin(back * 14.0 - time * 22.0);
              float ribs  = 0.90 + 0.10 * sin(a * 19.0 + n1 * 2.5);
              STIPPLE_CUT(coneAmt * frontEdge * backEdge * pulse * ribs)
              float shade = mix(0.84, 1.0, smoothstep(-1.0, 1.0, vP.y));
              gl_FragColor = vec4(vec3(0.95, 0.98, 1.0) * shade, 1.0);
            }`,
        }),
      ),
    );
    vapourCone.visible = false;

    const lexU = { lexAmt: { value: 0 } };
    const lexVortex = new THREE.Mesh(
      G('lex-vortex', () => {
        const pos = [];
        const uvs = [];
        const idx = [];
        const segs = 14;
        // Mirrored left (-1) and right (+1) strake-to-wing vortex sheets
        for (const side of [-1, 1]) {
          const base = pos.length / 3;
          for (let i = 0; i <= segs; i++) {
            const t = i / segs; // 0 = nose/LERX root, 1 = past trailing edge
            const z = 2.6 - t * 9.2; // Increased from 6.8 to 9.2 for a longer trail
            const innerX = side * (0.68 + t * 0.95);
            const outerX = side * (0.85 + Math.pow(t, 0.78) * 2.85);
            const y = 0.28 + Math.pow(t, 1.35) * 0.85; // Rises smoothly over the wing & tail
            pos.push(innerX, y, z, outerX, y + 0.08, z);

            uvs.push(0, t, 1, t);
            if (i < segs) {
              const a = base + i * 2;
              idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
            }
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(idx);
        return geo;
      }),
      keep(
        new THREE.ShaderMaterial({
          uniforms: { ...fxU, ...lexU },
          side: THREE.DoubleSide,
          vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: `uniform float lexAmt; uniform float time; varying vec2 vUv; ${STIPPLE}
            void main(){
              float t = vUv.y; // 0 = strake apex, 1 = aft trail
              float across = vUv.x; // 0 = fuselage side, 1 = outer wing
              float wobble = sin(t * 14.0 - time * 26.0) * 0.12;
              float core = smoothstep(0.0, 0.25, across + wobble) * (1.0 - smoothstep(0.45, 1.0, across + wobble));
              float lengthFade = smoothstep(0.0, 0.16, t) * (1.0 - smoothstep(0.55, 1.0, t));
              float wisps = 0.72 + 0.28 * sin(across * 18.0 + t * 10.0 - time * 32.0);
              STIPPLE_CUT(lexAmt * core * lengthFade * wisps)
              gl_FragColor = vec4(vec3(0.95, 0.98, 1.0), 1.0);
            }`,
        }),
      ),
    );
    lexVortex.visible = false;
        // Exact nozzle coordinates [x, y, z] and radius scale per airframe; blue: true for Russian-inspired jets.
    const PLUME_CONFIG = {
      mallet:   { nozzles: [[0, 0.02, -7.35]], rad: 1.55, len: 1.15, blue: false }, // F-16 (single)
      anvil:    { nozzles: [[-0.8, -0.05, -8.65], [0.8, -0.05, -8.65]], rad: 1.42, len: 1.10, blue: false }, // F-15
      mastiff:  { nozzles: [[-0.9, 0, -8.35], [0.9, 0, -8.35]], rad: 1.42, len: 1.10, blue: false }, // F/A-18
      ram:      { nozzles: [[-1.7, -0.1, -10.15], [1.7, -0.1, -10.15]], rad: 1.72, len: 1.35, blue: true }, // MiG-31
      bulwark:  { nozzles: [[-0.9, 0, -9.55], [0.9, 0, -9.55]], rad: 1.32, len: 1.00, blue: false }, // Tornado
      colossus: { nozzles: [[-1.0, 0, -10.35], [1.0, 0, -10.35]], rad: 1.75, len: 1.25, blue: false }, // J-20
      wren:     { nozzles: [[0, 0, -6.45]], rad: 1.35, len: 1.00, blue: false }, // F-5 / single nozzle in mesh
      shrike:   { nozzles: [[-1.35, -0.36, -7.95], [1.35, -0.36, -7.95]], rad: 1.48, len: 1.20, blue: true }, // Su-33
      squall:   { nozzles: [[-0.55, 0, -7.85], [0.55, 0, -7.85]], rad: 1.15, len: 1.05, blue: false }, // X-29 (twin nozzles in mesh)
      gale:     { nozzles: [[-0.85, 0, -9.75], [0.85, 0, -9.75]], rad: 1.62, len: 1.25, blue: false }, // F-22
      nightjar: { nozzles: [[-0.72, 0, -6.90], [0.72, 0, -6.90]], rad: 1.25, len: 0.95, blue: false }, // YF-23
      vega:     { nozzles: [[-0.8, 0, -9.15], [0.8, 0, -9.15]], rad: 1.35, len: 1.20, blue: true }, // MiG 1.44
    };

    function buildExhaustPlume() {
      const u = { thr: { value: 0 }, boost: { value: 0 }, blue: { value: 0 } };
      const group = new THREE.Group();

      const outer = new THREE.Mesh(
        G('plume-outer', () => {
          const g = new THREE.CylinderGeometry(0.36, 0.04, 1.0, 20, 1, true).rotateX(Math.PI / 2);
          g.translate(0, 0, -0.5);
          return g;
        }),
        keep(
          new THREE.ShaderMaterial({
            uniforms: { ...fxU, ...u },
            side: THREE.FrontSide,
            vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            fragmentShader: `uniform float thr; uniform float boost; uniform float blue; uniform float time; varying vec3 vP; ${STIPPLE}
              void main(){
                float t = clamp(-vP.z, 0.0, 1.0);
                float a = atan(vP.y, vP.x);
                float flicker = sin(a * 7.0 + time * 41.0) * 0.5 + sin(a * 13.0 - time * 53.0) * 0.5;
                float raggedTip = 1.0 - smoothstep(0.35 + flicker * 0.14, 0.98, t);
                float nozzleLip = smoothstep(0.0, 0.06, t);
                float diamonds = pow(max(0.0, cos(t * 22.0 - time * 28.0)), 3.0) * (1.0 - t);
                float cov = clamp(thr * 1.15, 0.0, 1.0) * nozzleLip * raggedTip * (0.82 + 0.18 * flicker);
                if (cov < 0.08) discard;
                STIPPLE_CUT(cov)
                vec3 stdHot = mix(vec3(1.0, 0.92, 0.65), vec3(0.85, 0.95, 1.0), boost * 0.65);
                vec3 stdMid = vec3(1.0, 0.48, 0.08);
                vec3 stdTip = vec3(0.85, 0.16, 0.02);
                vec3 stdCol = t < 0.45 ? mix(stdHot, stdMid, t / 0.45) : mix(stdMid, stdTip, (t - 0.45) / 0.55);

                vec3 ruHot = vec3(0.88, 0.97, 1.0);
                vec3 ruMid = vec3(0.24, 0.58, 1.0);
                vec3 ruTip = vec3(0.42, 0.22, 0.88);
                vec3 ruCol = t < 0.45 ? mix(ruHot, ruMid, t / 0.45) : mix(ruMid, ruTip, (t - 0.45) / 0.55);

                vec3 hotCol = mix(stdHot, ruHot, blue);
                vec3 col = mix(stdCol, ruCol, blue);
                col = mix(col, hotCol * 1.18, diamonds * (0.45 + 0.55 * boost));
                gl_FragColor = vec4(col, 1.0);
              }`,
          }),
        ),
      );
      outer.renderOrder = 2;

      const inner = new THREE.Mesh(
        G('plume-inner', () => {
          const g = new THREE.CylinderGeometry(0.24, 0.02, 0.62, 16, 1, true).rotateX(Math.PI / 2);
          g.translate(0, 0, -0.31);
          return g;
        }),
        keep(
          new THREE.ShaderMaterial({
            uniforms: { ...fxU, ...u },
            side: THREE.FrontSide,
            vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            fragmentShader: `uniform float thr; uniform float boost; uniform float blue; uniform float time; varying vec3 vP; ${STIPPLE}
              void main(){
                float t = clamp(-vP.z / 0.62, 0.0, 1.0);
                float a = atan(vP.y, vP.x);
                float pulse = 0.85 + 0.15 * sin(t * 28.0 - time * 48.0 + sin(a * 5.0));
                float cov = clamp((thr - 0.25) / 0.75, 0.0, 1.0) * (1.0 - smoothstep(0.25, 0.95, t)) * pulse;
                if (cov < 0.10) discard;
                STIPPLE_CUT(cov)
                vec3 stdCore = mix(vec3(1.0, 0.88, 0.55), vec3(0.92, 0.97, 1.0), boost);
                vec3 ruCore  = mix(vec3(0.55, 0.85, 1.0), vec3(0.92, 0.98, 1.0), boost);
                gl_FragColor = vec4(mix(stdCore, ruCore, blue), 1.0);
              }`,
          }),
        ),
      );
      inner.renderOrder = 1;

      group.add(inner, outer);
      group.userData.u = u;
      return group;
    }


    const playerPlumes = [buildExhaustPlume(), buildExhaustPlume()];

    const shadowQ = new THREE.Quaternion();
    const yawQ = new THREE.Quaternion();
    const groundN = V();
    function lowPassFx(dt) {
      const p = player;
      if (!p || !p.alive) return;
      const g = groundAt(p.pos.x, p.pos.z);
      const h = p.pos.y - g;
      // Spray and dust: rooster tails behind and below, thicker the lower and faster you go.
      if (h < 45 && p.speed > 120) {
        const k = (1 - h / 45) * Math.min(1, p.speed / 300);
        const water = heightAt(p.pos.x, p.pos.z) < 0;
        // Thrown forward with much of the jet's speed, it trails out behind the jet in view of
        // the chase camera instead of vanishing behind it at once.
        for (let i = 0; i < 3; i++) {
          if (Math.random() > k) continue;
          const back = Math.random() * 10;
          const x = p.pos.x - p.fwd.x * back + (Math.random() - 0.5) * 8;
          const z = p.pos.z - p.fwd.z * back + (Math.random() - 0.5) * 8;
          const y = groundAt(x, z) + 1;
          const up = (water ? 22 : 10) + Math.random() * 26 * k;
          const tone = water ? 0.95 : 0.7;
          haze.add(x, y, z, p.vel.x * 0.88 + (Math.random() - 0.5) * 24, up, p.vel.z * 0.88 + (Math.random() - 0.5) * 24, water ? 1 : 1.5, 2.5, water ? 13 : 20, tone, tone * (water ? 1 : 0.92), tone * (water ? 1.04 : 0.76), 0.8, 1.6);
        }
      }
      // Damage smoke: grey at half hull, black near the end.
      const hurt = 1 - p.hp / stats.maxHp;
      if (hurt > 0.5 && Math.random() < (hurt - 0.4) * 2.2 * dt * 30) {
        const at = tmpV3.copy(p.pos).addScaledVector(p.fwd, -6);
        const tone = 0.5 - (hurt - 0.5) * 0.7;
        haze.add(at.x, at.y, at.z, p.vel.x * 0.9, p.vel.y * 0.9 + 3, p.vel.z * 0.9, 1.8, 2.5, 14, tone, tone, tone, 0.8, 1.4);
      }
    }
    function drawLowPassFx(dt) {
      const p = player;
      const flying = p && p.alive && sortie && (state === 'flying' || state === 'paused');
      let amt = 0;
      if (flying) {
        const g = groundAt(p.pos.x, p.pos.z);
        const h = p.pos.y - g;
        amt = clamp(1 - h / 170, 0, 1) * 0.85;
        if (amt > 0) {
          const e = 6;
          groundN.set(groundAt(p.pos.x - e, p.pos.z) - groundAt(p.pos.x + e, p.pos.z), 2 * e, groundAt(p.pos.x, p.pos.z - e) - groundAt(p.pos.x, p.pos.z + e)).normalize();
          shadowQ.setFromUnitVectors(UP, groundN);
          yawQ.setFromAxisAngle(UP, Math.atan2(p.fwd.x, p.fwd.z));
          dropShadow.quaternion.copy(shadowQ).multiply(yawQ);
          dropShadow.position.set(p.pos.x, g + 0.6, p.pos.z);
          const span = 7 * p.mesh.scale.x * (1 + h / 200);
          dropShadow.scale.set(span, 1, span * 1.25);
        }
      }
      shadowU.shadowAmt.value = amt;
      dropShadow.visible = amt > 0.01;
      // 1. Single transonic shockwave ("sonic pop") when crossing the transonic threshold.
      if (flying) {
        if (!p._coneState) p._coneState = { pulse: 0, wasFast: false };
        const cs = p._coneState;
        const transonic = p.speed > 295 && p.boosting;

        // Triggers strictly once on the rising edge into transonic speed
        if (transonic && !cs.wasFast) {
          cs.pulse = 1.0;
        }
        cs.wasFast = transonic;

        if (cs.pulse > 0) cs.pulse = Math.max(0, cs.pulse - dt * 1.45);
        const flash = Math.sin(cs.pulse * Math.PI);
        coneU.coneAmt.value = flash * 0.98;

        if (vapourCone.parent !== p.mesh) p.mesh.add(vapourCone);
        if (cs.pulse > 0 && !(p.cloakT > simTime)) {
          const progress = 1.0 - cs.pulse;
          vapourCone.visible = true;
          vapourCone.position.set(0, 0, 4.0 - progress * 2.4);
          const flare = 0.88 + progress * 0.35;
          vapourCone.scale.set(4.6 * flare, 4.6 * flare, 5.4 * (0.9 + progress * 0.25));
        } else {
          vapourCone.visible = false;
        }
      } else {
        if (p && p._coneState) p._coneState.pulse = 0;
        coneU.coneAmt.value = 0;
        vapourCone.visible = false;
      }


      // 2. High-G leading-edge / strake condensation ribbons over the wings.
      let lex = 0;
      if (flying && p.speed > 165) {
        lex = clamp((p.pull - 0.55) / 0.40, 0, 1) * clamp((p.speed - 165) / 90, 0.35, 1);
      }
      lexU.lexAmt.value += (lex * 0.92 - lexU.lexAmt.value) * Math.min(1, dt * 8);
      if (flying && lexVortex.parent !== p.mesh) {
        p.mesh.add(lexVortex);
        lexVortex.position.set(0, 0.5, 0);
      }
      lexVortex.visible = lexU.lexAmt.value > 0.02 && !!flying && !(p.cloakT > simTime);

      // 3. Geometric 3D exhaust plumes aligned to each airframe's nozzles.
      if (flying && !(p.cloakT > simTime)) {
        const cfg = PLUME_CONFIG[run.airframe] || PLUME_CONFIG.wren;
        const thr = clamp(p.throttle ?? (p.speed / 310), 0, 1);
        const boost = p.boosting ? 1.0 : 0.0;
        const jitter = 0.94 + Math.random() * 0.12;
        const len = (2.0 + thr * 2.4 + boost * 2.8) * cfg.len * jitter;
        const rad = (1.0 + boost * 0.34) * cfg.rad;

        for (let i = 0; i < 2; i++) {
          const plume = playerPlumes[i];
          const noz = cfg.nozzles[i];
          if (!noz) {
            plume.visible = false;
            continue;
          }
          if (plume.parent !== p.mesh) p.mesh.add(plume);
          const u = plume.userData.u;
          u.thr.value += (thr - u.thr.value) * Math.min(1, dt * 12);
          u.boost.value += (boost - u.boost.value) * Math.min(1, dt * 10);
          u.blue.value = cfg.blue ? 1.0 : 0.0;

          plume.visible = u.thr.value > 0.08;
          plume.position.set(noz[0], noz[1], noz[2]);
          plume.scale.set(rad, rad, len);
        }
      } else {
        playerPlumes[0].visible = false;
        playerPlumes[1].visible = false;
      }
    }

    // ================================================================ incoming-missile markers
    // Red markers float on a sphere round your jet, one for each missile homing on you, on the
    // side it is coming from and pointing at it: an arrowhead with a ring that faces the missile.
    // They grow and pulse faster as it closes, and are drawn over everything, so the jet never
    // hides one. A missile that is spoofed, jammed or lost drops off at once.
    const THREAT_R = 14;
    const THREAT_RANGE = 4500;
    const threatArrowGeo = G('threat-arrow', () => new THREE.ConeGeometry(1.1, 3, 4).rotateX(Math.PI / 2).translate(0, 0, 1.5));
    const threatRingGeo = G('threat-ring', () => new THREE.RingGeometry(1.7, 2.15, 20));
    const threats = Array.from({ length: 8 }, () => {
      const g = new THREE.Group();
      const mat = keep(new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      g.add(new THREE.Mesh(threatArrowGeo, mat), new THREE.Mesh(threatRingGeo, mat));
      g.children.forEach((m) => (m.renderOrder = 30));
      g.visible = false;
      scene.add(g);
      return { g, mat };
    });
    function updateThreats() {
      let n = 0;
      if (player && player.alive && sortie && (state === 'flying' || state === 'paused')) {
        const list = [];
        for (const m of missiles) {
          if (m.dead || m.target !== player) continue;
          const d = m.pos.distanceTo(player.pos);
          if (d < THREAT_RANGE) list.push([d, m]);
        }
        list.sort((a, b) => a[0] - b[0]);
        for (const [d, m] of list.slice(0, threats.length)) {
          const { g, mat } = threats[n++];
          const close = 1 - d / THREAT_RANGE;
          const dir = tmpThreat.subVectors(m.pos, player.pos).normalize();
          const pulse = 0.5 + 0.5 * Math.sin(fxU.time.value * (5 + close * 22));
          g.position.copy(player.pos).addScaledVector(dir, THREAT_R);
          g.quaternion.setFromUnitVectors(LOCAL_FWD, dir);
          // About the same size on screen wherever it sits on the sphere. Lined up with the view
          // (a missile dead ahead or on your six) it would sit right over the jet, so it shrinks
          // and fades there; markers off to the sides stay bold.
          const toCam = g.position.distanceTo(camera.position);
          const inLine = clamp((Math.abs(dir.dot(camera.getWorldDirection(tmpThreat2))) - 0.6) / 0.3, 0, 1);
          g.scale.setScalar((0.55 + close * 0.9) * (1 + pulse * 0.15 * close) * clamp(toCam / 40, 0.4, 1.1) * (1 - inLine * 0.35));
          mat.opacity = (0.5 + 0.5 * pulse) * (1 - inLine * 0.5);
          g.visible = true;
        }
      }
      for (; n < threats.length; n++) threats[n].g.visible = false;
      return n;
    }
    const tmpThreat = V();
    const tmpThreat2 = V();

    // ================================================================ rendering
    const camFwd = V(0, 0, 1);
    const camUp = V(0, 1, 0);
    let camMode = 'chase';
    const flipY = new THREE.Quaternion().setFromAxisAngle(UP, Math.PI);
    function syncMeshes() {
      for (const u of units) {
        if (u.kind !== 'air' || u.gone) continue;
        u.mesh.position.copy(u.pos);
        u.mesh.quaternion.copy(u.quat);
      }
      let n = 0;
      for (const b of bullets) {
        if (n >= TRACERS) break;
        const o = n * 6;
        tracerPos[o] = b.x - b.vx * 0.018;
        tracerPos[o + 1] = b.y - b.vy * 0.018;
        tracerPos[o + 2] = b.z - b.vz * 0.018;
        tracerPos[o + 3] = b.x;
        tracerPos[o + 4] = b.y;
        tracerPos[o + 5] = b.z;
        const blue = b.team === 'blue';
        for (const k of [0, 3]) {
          tracerCol[o + k] = 1;
          tracerCol[o + k + 1] = blue ? 0.88 : 0.45;
          tracerCol[o + k + 2] = blue ? 0.45 : 0.3;
        }
        n += 1;
      }
      tracerGeo.setDrawRange(0, n * 2);
      tracerGeo.attributes.position.needsUpdate = true;
      tracerGeo.attributes.color.needsUpdate = true;
    }

    /** The eased field of view in flight, before the sonic pop's punch. */
    let camFov = 68;
    function updateCamera(dt) {
      const p = player;
      if (!p) return;
      const k2 = 1 - Math.exp(-dt * 5);
      if (camMode === 'nose' && p.alive) {
        p.mesh.visible = false;
        camera.position.copy(p.pos).addScaledVector(p.fwd, 3).addScaledVector(p.up, 1.5);
        camera.quaternion.copy(p.quat).multiply(flipY);
        camera.up.copy(p.up);
        camFwd.copy(p.fwd);
        camUp.copy(p.up);
      } else {
        p.mesh.visible = !p.gone;
        if (p.alive) {
          // The camera looks along the aim, not the nose, and keeps the horizon level.
          camFwd.lerp(aim.dir, 1 - Math.exp(-dt * 14)).normalize();
          camUp.lerp(UP, k2).normalize();
          camera.position.copy(p.pos).addScaledVector(camFwd, -36).addScaledVector(camUp, 9);
          camera.up.copy(camUp);
          camera.lookAt(tmpV.copy(p.pos).addScaledVector(camFwd, 50).addScaledVector(camUp, 3));
        } else {
          // Watch the wreck go down from where we were.
          camera.up.set(0, 1, 0);
          camera.lookAt(p.pos);
        }
      }
      const g = groundAt(camera.position.x, camera.position.z) + 3;
      if (camera.position.y < g) camera.position.y = g;
      applyShake(dt);
      // The view widens while boosting; the sonic pop punches it out a little more on top.
      // The punch is an offset from the eased field of view, never added into it, so it
      // doesn't pile up frame on frame; it and the pop's jolt follow the Camera shake setting.
      camFov += (68 + (p.boosting ? 7 : 0) - camFov) * Math.min(1, dt * 4);
      const pop = p.alive && p._coneState ? Math.pow(p._coneState.pulse, 2) * (SHAKE_SCALE[prefs.shake] ?? 1) : 0;
      const fov = camFov + pop * 2.5;
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      if (pop > 0) {
        camera.position.x += (Math.random() - 0.5) * pop * 0.45;
        camera.position.y += (Math.random() - 0.5) * pop * 0.45;
      }

    }

    // Hired wingmen fly their manufacturer's free jet.
    const wingShape = () => (run && run.faction === 'korvan' ? 'mallet' : 'wren');
    // A plane circling over the theatre behind the menus.
    let show = null;
    function setShowcase(airframe) {
      clearWorld();
      sortie = null;
      const act = run ? Math.min(run.act, 2) : 0;
      const th = THEATRES[act];
      const seed = (run ? run.seed : 4242) + act * 7919;
      // Behind the menus: only terrain the circling jet clears.
      const type = ['islands', 'coast', 'flatlands', 'islands'][seed % 4];
      const spec = { type, mix: null, biome: pickBiome(rng(seed + 9), act, type) };
      buildTerrain(seed, th, spec);
      buildDetails(seed, th);
      const showWeather = pickWeather(spec, seed, false);
      applyTheatre(th, false, biomeOf(spec), showWeather);
      buildClouds(seed + 1, showWeather);

      const id = airframe || (run ? run.airframe : 'wren');
      const af = AIRFRAMES[id];
      const mesh = fighterMesh(af.color, af.accent, id);
      entityGroup.add(mesh);
      const wings = (run && !airframe ? run.wingmen : []).map(() => {
        const m = fighterMesh(AIR.wing.color, AIR.wing.accent, wingShape(), run.faction);
        entityGroup.add(m);
        return m;
      });
      show = { mesh, wings, t: 0 };
    }
    function showcaseStep(dt) {
      if (!show) return;
      show.t += dt;
      const a = show.t * 0.07;
      const R = 2600;
      const place = (mesh, ahead, side) => {
        const aa = a + ahead / R;
        const r = R + side;
        const pos = V(Math.cos(aa) * r, 1500, Math.sin(aa) * r);
        const f = V(-Math.sin(aa), 0, Math.cos(aa));
        const upv = V(0, 1, 0).addScaledVector(V(-Math.cos(aa), 0, -Math.sin(aa)), 0.22).normalize();
        const right = V().crossVectors(upv, f).normalize();
        upv.crossVectors(f, right);
        tmpM.makeBasis(right, upv, f);
        mesh.position.copy(pos);
        mesh.quaternion.setFromRotationMatrix(tmpM);
        return { pos, f, upv };
      };
      const lead = place(show.mesh, 0, 0);
      show.wings.forEach((m, i) => place(m, -40 - i * 12, i ? -60 : 60));
      const b = show.t * 0.12;
      const right = V().crossVectors(lead.upv, lead.f).normalize();
      camera.position.copy(lead.pos).addScaledVector(right, Math.cos(b) * 34).addScaledVector(lead.f, Math.sin(b) * 34 - 6).addScaledVector(lead.upv, 9);
      camera.up.set(0, 1, 0);
      camera.lookAt(lead.pos);
      if (camera.fov !== 55) {
        camera.fov = 55;
        camera.updateProjectionMatrix();
      }
      fire.update(dt);
      smoke.update(dt);
      haze.update(dt);
      shock.update(dt);
    }

    function render(dt) {
      if (state === 'flying' || state === 'paused' || (state === 'loading' && sortie)) {
        syncMeshes();
        updateCamera(dt);
      } else showcaseStep(dt);
      updateThreats();
      drawLowPassFx(dt);
      renderer.getDrawingBufferSize(bufSize);
      const scale = viewLines() / (2 * Math.tan((camera.fov * Math.PI) / 360));
      for (const pool of [fire, smoke, haze]) {
        pool.uniforms.scale.value = scale;
        pool.uniforms.fogNear.value = scene.fog.near;
        pool.uniforms.fogFar.value = scene.fog.far;
        pool.upload();
      }
      shock.draw();
      if (state !== 'paused') {
        const step = Math.min(dt, 0.1);
        fxU.time.value += step;
        for (const sp of detailSpinners) sp.obj.rotation[sp.axis] += sp.speed * step;
      }
      lightFoliage();
      regroupFoliage();
      fxU.fogNear.value = scene.fog.near;
      fxU.fogFar.value = scene.fog.far;
      cloudShadowU.cloudOff.value.copy(cloudU.wind.value).multiplyScalar(fxU.time.value);
      sortClouds();
      const inCloud = cloudDepthAt(camera.position);
      veilU.veil.value += (inCloud * 0.85 - veilU.veil.value) * Math.min(1, dt * 6);
      cloudVeil.visible = veilU.veil.value > 0.01;
      if (cloudVeil.visible) placeVeil();
      // Apply overcast/underdeck cooling only when the camera sits beneath the cloud ceiling.
      const wantUnder = weatherLook.underCool > 0 ? weatherLook.underCool * clamp((weatherLook.ceilingY + 220 - camera.position.y) / 560, 0, 1) : 0;
      weatherLook.curUnder += (wantUnder - weatherLook.curUnder) * Math.min(1, dt * 3);
      skyUniforms.underTint.value = weatherLook.curUnder;
      hemi.intensity = weatherLook.baseHemi * (1 - weatherLook.curUnder * 0.12);
      sun.intensity = weatherLook.baseSun * (1 - weatherLook.curUnder * 0.34);
      scene.fog.color.copy(weatherLook.baseFog).lerp(weatherLook.coolFog, weatherLook.curUnder);
      updateMist(dt);
      updateRain(dt);
      updateFlare(dt);
      sky.position.copy(camera.position);
      sea.position.x = Math.round(camera.position.x / SEA_STEP) * SEA_STEP;
      sea.position.z = Math.round(camera.position.z / SEA_STEP) * SEA_STEP;
      drawScene();
      drawHud();
      if (state === 'flying') {
        hudSet('credits', fmt(run.credits + sortie.earned));
        hudSet('kills', sortie.kills);
        hudSet('time', kit.formatTime(sortie.time));
        audio.setEngine(player.alive ? 0.4 + (player.speed - 115) / 900 : 0, player.boosting);
      } else audio.setEngine(0, false);
    }

    let acc = 0;
    const mainLoop = kit.loop(signal, (dt) => {
      if (state === 'flying') {
        acc += dt;
        let n = 0;
        while (acc >= DT && n < 4 && state === 'flying') {
          stepSim(DT);
          acc -= DT;
          n += 1;
        }
        if (n === 4) acc = 0;
      } else if (pointerLocked()) releaseMouse();
      render(dt);
    });

    // ================================================================ input
    function onKey(e) {
      if (state === 'flying') {
        if (e.code === 'Space' && !e.repeat) pendingFire = true;
        else if (e.code === 'KeyR' && !e.repeat) {
          player.weapon = player.weapon === 'msl' ? 'sp' : 'msl';
          player.lock = 0;
          player.locks = [];
        } else if (e.code === 'KeyT' && !e.repeat) cycleTarget();
        else if (e.code === 'KeyF' && !e.repeat) playerFlares();
        else if (e.code === 'KeyC' && !e.repeat) camMode = camMode === 'chase' ? 'nose' : 'chase';
        else if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat) pause();
        else if (e.code === 'KeyM' && !e.repeat) toggleSound();
      } else if (state === 'paused' && (e.code === 'KeyP' || e.code === 'Escape') && !e.repeat) {
        // The Esc that released the mouse (and so paused) mustn't also resume.
        if (performance.now() - lockLostAt > 400) resume();
      }
    }
    const keys = kit.keyboard(signal, onKey);
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (state !== 'flying') return;
        captureMouse();
        if (e.button === 0) mouse.gun = true;
        else if (e.button === 2) cycleTarget();
      },
      { signal },
    );
    canvas.addEventListener(
      'mousemove',
      (e) => {
        if (state !== 'flying' || !pointerLocked()) return;
        mouse.dx += clamp(e.movementX || 0, -150, 150);
        mouse.dy += clamp(e.movementY || 0, -150, 150);
      },
      { signal },
    );
    document.addEventListener(
      'pointerlockchange',
      () => {
        if (pointerLocked()) {
          mouse.lockSortie = sortie;
          return;
        }
        // Esc (or switching window) released the mouse: pause, so you aren't flying without roll.
        // Only for this sortie's capture: a release left over from the last one arrives late.
        if (state === 'flying' && mouse.lockSortie === sortie) {
          lockLostAt = performance.now();
          pause();
        }
        mouse.lockSortie = null;
      },
      { signal },
    );
    window.addEventListener('pointerup', (e) => e.button === 0 && (mouse.gun = false), { signal });
    window.addEventListener('blur', () => (mouse.gun = false), { signal });
    app.addEventListener('contextmenu', (e) => state === 'flying' && e.preventDefault(), { signal });
    kit.onHide(signal, () => state === 'flying' && pause());

    function toggleSound() {
      prefs.sound = prefs.sound === 'on' ? 'off' : 'on';
      storage.set('prefs', prefs);
      if (prefs.sound === 'on') audio.start();
      else audio.stop();
      if (sortie) say(`Sound ${prefs.sound}`, '#c9d1d9', 1);
    }
    function applyPrefs(values) {
      const qualityChanged = (values.quality && values.quality !== prefs.quality) || (values.filter && values.filter !== prefs.filter);
      Object.assign(prefs, values);
      storage.set('prefs', prefs);
      if (prefs.sound === 'on') audio.start();
      else audio.stop();
      if (qualityChanged) applyQuality();
    }
    const prefOptions = () => [
      { id: 'mouse', label: 'Mouse speed', value: prefs.mouse, choices: [{ value: 'low', label: 'Low' }, { value: 'med', label: 'Medium' }, { value: 'high', label: 'High' }] },
      { id: 'pitch', label: 'Arrow keys', value: prefs.pitch, choices: [{ value: 'flight', label: '↓ pulls up' }, { value: 'arcade', label: '↑ pulls up' }] },
      { id: 'sound', label: 'Sound', value: prefs.sound, choices: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
      { id: 'quality', label: 'Graphics', value: prefs.quality, choices: [{ value: 'high', label: 'High' }, { value: 'low', label: 'Fast' }] },
      { id: 'shake', label: 'Camera shake', value: prefs.shake, choices: [{ value: 'off', label: 'Off' }, { value: 'low', label: 'Low' }, { value: 'full', label: 'Full' }] },
      { id: 'filter', label: 'Retro filter', value: prefs.filter, choices: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }] },
    ];

    // The Retro filter option applies at once (the 3D view behind the panel shows it), and gets
    // a resolution slider: lines the view is drawn at, 160-720.
    function addFilterControls() {
      const option = [...overlay.el.querySelectorAll('.kit-option')].find((o) => o.querySelector('.kit-option__label')?.textContent === 'Retro filter');
      if (!option) return;
      const lines = h('output', { class: 'ct-lines__value' });
      const range = h('input', {
        class: 'ct-lines__range',
        type: 'range',
        min: LINES_MIN,
        max: LINES_MAX,
        step: 20,
        value: retroLines(),
        'aria-label': 'Retro filter resolution',
        oninput: () => {
          prefs.lines = +range.value;
          storage.set('prefs', prefs);
          sizeRetro();
          show();
        },
      });
      const show = () => {
        lines.textContent = `${retroLines()} lines`;
        range.disabled = !retroOn();
      };
      for (const btn of option.querySelectorAll('.kit-seg__btn')) {
        btn.addEventListener('click', () => {
          applyPrefs({ filter: btn.textContent === 'Off' ? 'off' : 'on' });
          show();
        });
      }
      option.append(h('div', { class: 'ct-lines' }, range, lines));
      show();
    }

    function pause() {
      if (state !== 'flying') return;
      state = 'paused';
      mouse.gun = false;
      mouse.dx = mouse.dy = 0;
      keys.held.clear();
      releaseMouse();
      pauseMenu();
    }
    function pauseMenu() {
      overlay.show({
        kicker: `${sortie.contract.name} · ${kit.formatTime(sortie.time)}`,
        title: 'Paused',
        text: 'Aborting counts as a failed contract: no pay, but you keep your bounties.',
        options: prefOptions(),
        buttons: [
          { label: 'Resume', primary: true, onClick: (v) => (applyPrefs(v), resume()) },
          { label: 'Controls', onClick: (v) => (applyPrefs(v), showHelp(pauseMenu)) },
          { label: 'Abort contract', onClick: (v) => (applyPrefs(v), abortSortie()) },
        ],
      });
      addFilterControls();
    }
    function resume() {
      if (state !== 'paused') return;
      overlay.hide();
      state = 'flying';
      acc = 0;
      captureMouse(); // may be refused straight after Esc; then the view says to click
    }
    function abortSortie() {
      if (!sortie) return;
      sortie.status = 'failed';
      sortie.failReason = 'You aborted the contract';
      overlay.hide();
      state = 'flying';
      finishSortie();
    }

    // ================================================================ run flow
    const save = () => {
      if (!run || !run.custom) storage.set('run', run);
    };
    const saveMeta = () => storage.set('meta', meta);
    const ACT_NAMES = ['I', 'II', 'III'];
    const round10 = (n) => Math.round(n / 10) * 10;

    function makeBoard() {
      const r = rng(run.seed + run.act * 1000 + run.step * 37 + 5);
      const actScale = 1 + 0.4 * run.act;
      const seed = () => Math.floor(r() * 1e9);
      if (run.step >= STEPS_PER_ACT - 1) {
        const type = BOSS_OF[run.act];
        const s = seed();
        return [{ type, threat: 3, mod: null, pay: round10(CONTRACTS[type].base * actScale), seed: s, terrain: pickTerrain(type, s, run.act) }];
      }
      const types = ['sweep', 'intercept', 'strike', 'escort', 'shipping', 'bounty'];
      for (let i = types.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [types[i], types[j]] = [types[j], types[i]];
      }
      return types.slice(0, 3).map((type) => {
        const threat = 1 + Math.floor(r() * 3);
        const mod = r() < 0.4 ? pick(r, ['storm', 'reinforced', 'ace']) : null;
        const modPay = mod === 'reinforced' ? 1.3 : mod === 'storm' ? 1.15 : 1;
        const s = seed();
        return { type, threat, mod, pay: round10(CONTRACTS[type].base * actScale * (0.7 + 0.3 * threat) * modPay), seed: s, terrain: pickTerrain(type, s, run.act) };
      });
    }
    const MOD_TEXT = { storm: 'Storm: poor visibility, +15% pay', reinforced: 'Reinforced: 50% more enemies, +30% pay', ace: 'Ace sighted: an enemy ace joins in, with a big bounty' };
    /** 3,200 cr (rare parts 4,200) in Act I, up by half each act, times the manufacturer's rate:
     *  Korvan charges 150%, Lyrae 80%. */
    const modPrice = (m) => round10((m.rarity > 1 ? 4200 : 3200) * (1 + 0.5 * run.act) * FACTIONS[run.faction].upgradeCost);
    function offerMods(r, n) {
      const pool = MODS.filter((m) => !owns(m.id));
      const out = [];
      while (out.length < n && pool.length) {
        const weights = pool.map((m) => (m.rarity > 1 ? 0.45 : 1));
        let x = r() * weights.reduce((a, b) => a + b, 0);
        let i = 0;
        while (x > weights[i]) x -= weights[i++];
        out.push(pool.splice(Math.min(i, pool.length - 1), 1)[0].id);
      }
      return out;
    }
    const repairCost = () => 3 + run.act;
    const wingCost = () => 700 + run.act * 250;
    /** Changing airframe mid-run costs the new one's full price: there is no trade-in, so every jet
     *  bought on the way is money not saved towards the flagship. */
    const swapCost = (id) => AIRFRAMES[id].price;
    /** The manufacturer's flagship: the run's long-term goal. */
    const flagshipOf = (fid) => Object.keys(AIRFRAMES).find((id) => AIRFRAMES[id].faction === fid && AIRFRAMES[id].tier === 3);

    /** Starts a run with `airframe`, and with its manufacturer for good. `quiet`: don't show the base yet. */
    function newRun(airframe, quiet = false) {
      const af = AIRFRAMES[airframe];
      run = { seed: Math.floor(Math.random() * 1e9), faction: af.faction, airframe, special: af.special, hp: af.hp, credits: START_CREDITS - af.price, mods: {}, act: 0, step: 0, wingmen: [], kills: 0, earned: 0, sorties: 0, board: null, shop: null, inSortie: false, wingNames: 0 };
      meta.runs += 1;
      saveMeta();
      if (!quiet) enterBase();
    }
    function enterBase(note) {
      prepareBase();
      showBase(note);
    }
    function prepareBase() {
      if (!run.board) run.board = makeBoard();
      if (!run.shop) run.shop = offerMods(rng(run.seed + run.act * 1000 + run.step * 37 + 9), 3);
      save();
      setShowcase();
    }
    function showBase(note) {
      hideLoad();
      setHouse(run.faction);
      state = 'base';
      overlay.hide();
      hud.el.hidden = true;
      baseEl.hidden = false;
      renderBase();
      if (note) kit.toast(root, note, 2600);
    }

    const stat = (label, value) => h('div', { class: 'ct-stat' }, h('dt', {}, label), h('dd', {}, value));
    function renderBase() {
      const st = computeStats();
      run.hp = Math.min(run.hp, st.maxHp);
      const th = THEATRES[run.act];
      const af = AIRFRAMES[run.airframe];
      const sp = SPECIALS[run.special];
      const steps = Array.from({ length: STEPS_PER_ACT }, (_, i) =>
        h(
          'li',
          { class: `ct-step${i < run.step ? ' is-done' : i === run.step ? ' is-now' : ''}`, title: i === STEPS_PER_ACT - 1 ? 'Boss' : `Contract ${i + 1}` },
          i === STEPS_PER_ACT - 1 ? 'Boss' : String(i + 1),
        ),
      );
      const head = h(
        'header',
        { class: 'ct-head' },
        lockup(run.faction, { size: 'sm', motto: false }),
        h('div', { class: 'ct-head__act' }, h('p', { class: 'ct-kicker' }, `Act ${ACT_NAMES[run.act]} of III`), h('h2', { class: 'ct-title' }, th.name)),
        h('ol', { class: 'ct-steps' }, steps),
        h('dl', { class: 'ct-wallet' }, stat('Credits', fmt(run.credits)), stat('Hull', `${run.hp}/${st.maxHp}`), stat('Upgrades', `${Object.keys(run.mods).length}/${MODS.length}`)),
      );
      const boss = run.step >= STEPS_PER_ACT - 1;
      const board = h(
        'section',
        { class: 'ct-board' },
        h('h3', { class: 'ct-h3' }, boss ? 'Boss contract' : 'Contract board'),
        h('p', { class: 'ct-note' }, boss ? 'Finish the act by taking down the Combine’s heavy hitter.' : 'Pick one. The other two are gone once you fly.'),
        ...run.board.map((card) => {
          const c = CONTRACTS[card.type];
          return h(
            'button',
            { class: `ct-card${c.boss ? ' ct-card--boss' : ''}`, type: 'button', 'data-type': card.type, onclick: () => brief(card) },
            h('span', { class: 'ct-card__top' }, h('strong', {}, c.name), h('span', { class: 'ct-threat', title: `Threat ${card.threat} of 3` }, '▲'.repeat(card.threat) + '△'.repeat(3 - card.threat))),
            h('span', { class: 'ct-card__text' }, c.text),
            h('span', { class: 'ct-card__terrain' }, terrainName(card.terrain || pickTerrain(card.type, card.seed, run.act))),
            card.mod ? h('span', { class: `ct-tag ct-tag--${card.mod}` }, MOD_TEXT[card.mod]) : null,
            h('span', { class: 'ct-card__pay' }, `${fmt(card.pay * computeStats().credits)} cr`),
          );
        }),
      );
      const missing = st.maxHp - run.hp;
      const canRepair = Math.min(missing, Math.floor(run.credits / repairCost()));
      const cheapest = Math.min(...Object.keys(AIRFRAMES).filter((id) => id !== run.airframe && AIRFRAMES[id].faction === run.faction).map(swapCost));
      const row = (title, detail, button) => h('div', { class: 'ct-row' }, h('div', {}, h('strong', {}, title), h('span', { class: 'ct-row__detail' }, detail)), button);
      const btn = (label, onClick, disabled = false, extra = '') => h('button', { class: `btn btn--secondary ct-btn ${extra}`, type: 'button', disabled: disabled || null, onclick: onClick }, label);
      const modsOwned = Object.entries(run.mods).filter(([, n]) => n > 0);
      const hangar = h(
        'section',
        { class: 'ct-hangar' },
        h('h3', { class: 'ct-h3' }, 'Hangar'),
        row(`${af.name} · ${af.role}`, `${af.text} Turns best at ${af.corner} km/h; stalls below ${Math.round((computeStats().stallSpeed * 3.6) / 10) * 10} km/h.`, btn('Change', () => chooseAirframe(), run.credits < cheapest)),
        flagshipGoal(),
        row('Repairs', missing ? `${missing} hull damage · ${repairCost()} cr per point` : 'Hull at full strength', btn(missing ? `Repair ${canRepair || ''}`.trim() : 'Repaired', () => {
          run.credits -= canRepair * repairCost();
          run.hp += canRepair;
          save();
          renderBase();
        }, !missing || !canRepair)),
        row(
          `Wingmen ${run.wingmen.length}/2`,
          run.wingmen.length ? `${run.wingmen.map((w) => w.name).join(' and ')} fly with you. Lost if shot down.` : 'Hired pilots fly beside you and pick fights of their own.',
          btn(`Hire (${fmt(wingCost())})`, hireWingman, run.wingmen.length >= 2 || run.credits < wingCost()),
        ),
        row(`Special: ${sp.name}`, sp.text, btn('Change', chooseSpecial)),
        h('h4', { class: 'ct-h4' }, 'Parts dealer'),
        ...run.shop.map((id) => {
          const m = MOD[id];
          const price = modPrice(m);
          return row(m.name, m.text, btn(`${fmt(price)} cr`, () => buyMod(id, price), run.credits < price));
        }),
        run.shop.length ? null : h('p', { class: 'ct-note' }, 'Sold out until the next contract.'),
        modsOwned.length ? h('div', { class: 'ct-mods' }, modsOwned.map(([id]) => h('span', { class: 'ct-chip', title: MOD[id].text }, MOD[id].name))) : null,
      );
      const foot = h(
        'footer',
        { class: 'ct-foot' },
        h('button', { class: 'btn btn--secondary ct-btn', type: 'button', onclick: () => showTitle() }, 'Menu (run saved)'),
        h('button', { class: 'btn btn--secondary ct-btn ct-btn--danger', type: 'button', onclick: confirmAbandon }, 'Abandon run'),
      );
      baseEl.replaceChildren(head, h('div', { class: 'ct-cols' }, board, hangar), foot);
    }

    /** How far the savings are from the manufacturer's flagship, until it is bought. */
    function flagshipGoal() {
      const id = flagshipOf(run.faction);
      if (!id || run.airframe === id) return null;
      const price = AIRFRAMES[id].price;
      const have = clamp(run.credits / price, 0, 1);
      return h(
        'div',
        { class: 'ct-goal', 'data-airframe': id },
        h('span', { class: 'ct-goal__k' }, `Flagship · ${AIRFRAMES[id].name}`),
        h('span', { class: 'ct-goal__track' }, h('span', { class: 'ct-goal__v', style: `--v:${have.toFixed(3)}` })),
        h('span', { class: 'ct-goal__n' }, run.credits >= price ? 'Affordable now' : `${fmt(price - run.credits)} cr to go`),
      );
    }
    function buyMod(id, price) {
      if (run.credits < price) return;
      run.credits -= price;
      applyMod(id);
      run.shop = run.shop.filter((x) => x !== id);
      save();
      renderBase();
    }
    function applyMod(id) {
      if (owns(id)) return;
      run.mods[id] = 1;
      if (id === 'plating') run.hp += PLATING;
    }
    function hireWingman() {
      if (run.wingmen.length >= 2 || run.credits < wingCost()) return;
      run.credits -= wingCost();
      const used = new Set(run.wingmen.map((w) => w.name));
      const name = WING_NAMES.find((n, i) => !used.has(n) && i >= (run.wingNames || 0) % WING_NAMES.length) || WING_NAMES.find((n) => !used.has(n));
      run.wingNames = (run.wingNames || 0) + 1;
      run.wingmen.push({ name });
      save();
      setShowcase();
      renderBase();
    }
    function chooseSpecial() {
      const list = h(
        'div',
        { class: 'ct-pick' },
        Object.entries(SPECIALS).filter(([, s]) => s.faction === run.faction).map(([id, s]) =>
          h(
            'button',
            { class: 'ct-pickcard', type: 'button', disabled: id === run.special || run.credits < s.price || null, onclick: () => {
              run.credits -= s.price;
              run.special = id;
              save();
              overlay.hide();
              renderBase();
            } },
            h('strong', {}, s.name),
            h('span', {}, s.text),
            h('em', {}, id === run.special ? 'Fitted' : `${fmt(s.price)} cr`),
          ),
        ),
      );
      overlay.show({ kicker: `${FACTIONS[run.faction].name} · credits ${fmt(run.credits)}`, title: 'Special weapon', text: 'R switches between missiles and the special in flight.', content: list, buttons: [{ label: 'Back', onClick: () => overlay.hide() }] });
    }
    /** Mid-run: trade the current jet in for another of the same manufacturer's. */
    function chooseAirframe() {
      const f = FACTIONS[run.faction];
      const list = h(
        'div',
        { class: 'ct-planes' },
        Object.entries(AIRFRAMES)
          .filter(([, af]) => af.faction === run.faction)
          .map(([id, af]) => {
            const cost = swapCost(id);
            const current = id === run.airframe;
            return planeTile(id, {
              disabled: current || cost > run.credits,
              price: current ? 'Flying it now' : cost ? `${fmt(cost)} cr` : 'Free swap',
              note: current ? null : cost > run.credits ? `${fmt(cost - run.credits)} cr short` : null,
              onClick: () => {
                run.credits -= cost;
                run.airframe = id;
                run.special = af.special;
                run.hp = computeStats().maxHp;
                save();
                overlay.hide();
                setShowcase();
                renderBase();
              },
            });
          }),
      );
      overlay.show({
        kicker: `${f.name} · credits ${fmt(run.credits)}`,
        title: 'Change airframe',
        text: `The new jet comes fully repaired, with its own special weapon. There is no trade-in: the ${AIRFRAMES[run.airframe].name} goes back to ${f.short}.`,
        content: list,
        buttons: [{ label: 'Back', onClick: () => overlay.hide() }],
      });
    }

    // ---------------------------------------------------------------- new run: pick a manufacturer
    /** Four bars for a jet's character, scaled across the whole roster. */
    function specBars(af) {
      const rows = [
        ['Hull', af.hp / 235],
        ['Speed', (af.speed - 0.82) / 0.42],
        ['Agility', (af.turn - 0.76) / 0.56],
        ['Missiles', af.missiles / 112],
      ];
      return h(
        'span',
        { class: 'ct-bars', 'aria-hidden': 'true' },
        rows.map(([k, v]) => h('span', { class: 'ct-bar' }, h('span', { class: 'ct-bar__k' }, k), h('span', { class: 'ct-bar__track' }, h('span', { class: 'ct-bar__v', style: `--v:${clamp(v, 0.06, 1).toFixed(2)}` })))),
      );
    }
    /** An airframe as a card: its picture, name, role, price and character. */
    function planeTile(id, { disabled = false, price, note = null, onClick }) {
      const af = AIRFRAMES[id];
      const pic = planeThumb(id);
      return h(
        'button',
        { class: `ct-plane${disabled ? ' is-locked' : ''}`, type: 'button', 'data-airframe': id, 'data-tier': af.tier, disabled: disabled || null, onclick: onClick },
        h('span', { class: 'ct-plane__pic' }, pic ? h('img', { src: pic, alt: '', draggable: 'false' }) : null),
        h('span', { class: 'ct-plane__top' }, h('strong', { class: 'ct-plane__name ct-vt' }, af.name), h('em', { class: 'ct-price' }, price)),
        h('span', { class: 'ct-plane__role' }, `${af.role} · ${SPECIALS[af.special].name}`),
        specBars(af),
        note ? h('span', { class: 'ct-plane__note' }, note) : null,
      );
    }
    const partFrom = (fid) => round10(3200 * FACTIONS[fid].upgradeCost);
    function chooseMaker() {
      setHouse('contrail');
      if (!show || show.preview) setShowcase();
      const column = (fid) => {
        const f = FACTIONS[fid];
        return h(
          'section',
          { class: 'ct-maker', 'data-house': fid },
          h('header', { class: 'ct-maker__head' }, lockup(fid, { size: 'lg' })),
          h('ul', { class: 'ct-maker__traits' }, f.traits.map((t) => h('li', {}, t)), h('li', {}, `Parts from ${fmt(partFrom(fid))} cr`)),
          h(
            'div',
            { class: 'ct-planes' },
            Object.entries(AIRFRAMES)
              .filter(([, af]) => af.faction === fid)
              .map(([id, af]) => {
                const open = af.tier <= 1 && af.price <= START_CREDITS;
                return planeTile(id, {
                  disabled: !open,
                  price: af.price ? `${fmt(af.price)} cr` : 'Free',
                  note: open ? (af.price ? `leaves ${fmt(START_CREDITS - af.price)} cr` : `keeps all ${fmt(START_CREDITS)} cr`) : af.tier === 3 ? 'Flagship · earn it' : 'Buy it mid-run',
                  onClick: () => offerContract(id),
                });
              }),
          ),
        );
      };
      overlay.show({
        kicker: 'New run · 1 of 2',
        title: 'Choose a manufacturer',
        text: `You start with ${fmt(START_CREDITS)} cr. Each manufacturer has a free jet and one you can buy now; the rest you earn your way to, and its flagship is the prize. You fly for the one you pick for the whole run.`,
        content: h('div', { class: 'ct-makers' }, column('korvan'), column('lyrae')),
        buttons: [{ label: 'Back', onClick: () => showTitle() }],
      });
    }
    /** Step two: the contract, in the manufacturer's colours, with the jet circling behind. */
    function offerContract(id) {
      const af = AIRFRAMES[id];
      const f = FACTIONS[af.faction];
      setHouse(af.faction);
      setShowcase(id);
      show.preview = true;
      const pic = planeThumb(id);
      const sp = SPECIALS[af.special];
      overlay.show({
        kicker: `New run · 2 of 2 · ${f.name}`,
        title: `Sign with ${f.short}`,
        text: `${af.price ? `The ${af.name} costs ${fmt(af.price)} of your ${fmt(START_CREDITS)} cr.` : `The ${af.name} is free, and you keep all ${fmt(START_CREDITS)} cr.`} Sign, and for this whole run you fly only ${f.short} jets, fit only ${f.short} special weapons and pay ${f.short} prices for parts.`,
        content: h(
          'div',
          { class: 'ct-offer', 'data-airframe': id },
          lockup(af.faction, { size: 'lg' }),
          h('div', { class: 'ct-offer__pic' }, pic ? h('img', { src: pic, alt: '', draggable: 'false' }) : null),
          h(
            'div',
            { class: 'ct-offer__spec' },
            h('p', { class: 'ct-offer__name' }, h('strong', { class: 'ct-vt' }, af.name), h('span', {}, af.role)),
            h('p', { class: 'ct-note' }, af.text),
            specBars(af),
            h('p', { class: 'ct-offer__special' }, h('strong', {}, sp.name), ` · ${sp.text}`),
          ),
        ),
        stats: [
          ['Airframe', af.price ? fmt(af.price) : 'Free'],
          ['Credits left', fmt(START_CREDITS - af.price)],
          ['Parts from', fmt(partFrom(af.faction))],
        ],
        buttons: [
          { label: `Sign with ${f.short}`, primary: true, onClick: () => signWith(id) },
          { label: 'Back', onClick: () => chooseMaker() },
        ],
      });
    }
    function signWith(id) {
      const af = AIRFRAMES[id];
      const sheet = brandSheet(af.faction, {
        code: 1,
        list: [
          ['Pilot contract', 'Signed'],
          ['Airframe', af.name],
          ['Credits', `${fmt(START_CREDITS - af.price)} cr`],
          ['First theatre', THEATRES[0].name],
        ],
        status: `welcome to ${FACTIONS[af.faction].name.toLowerCase()}`,
      });
      loading(sheet, 1400, () => {
        newRun(id, true);
        prepareBase();
      }, () => showBase());
    }
    function confirmAbandon() {
      overlay.show({
        title: 'Abandon this run?',
        text: 'The run, its airframe and its upgrades are gone for good.',
        buttons: [
          { label: 'Keep flying', primary: true, onClick: () => overlay.hide() },
          { label: 'Abandon run', onClick: () => endRun(false, 'You abandoned the run') },
        ],
      });
    }

    function brief(card) {
      const c = CONTRACTS[card.type];
      const st = computeStats();
      const lines = [
        ['Pay', `${fmt(card.pay * st.credits)} cr plus bounties`],
        ['Threat', ['Low', 'Medium', 'High'][card.threat - 1]],
        ['Terrain', terrainName(card.terrain || pickTerrain(card.type, card.seed, run.act))],
        ['Hull', `${run.hp}/${st.maxHp}`],
        ['Loadout', `${st.missiles} missiles · ${st.specialAmmo} ${SPECIALS[run.special].name}`],
      ];
      if (card.mod) lines.push(['Conditions', MOD_TEXT[card.mod]]);
      if (run.wingmen.length) lines.push(['Wingmen', run.wingmen.map((w) => w.name).join(', ')]);
      overlay.show({
        kicker: c.boss ? `Act ${ACT_NAMES[run.act]} · Boss` : `Act ${ACT_NAMES[run.act]} · Contract ${run.step + 1} of ${STEPS_PER_ACT - 1}`,
        title: c.name,
        text: c.text,
        content: h('dl', { class: 'ct-brief' }, lines.map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, b)))),
        buttons: [
          { label: 'Launch', primary: true, onClick: () => launchLoaded(card) },
          { label: 'Back', onClick: () => overlay.hide() },
        ],
      });
    }

    /** Straight into a sortie (the debug hooks use this); the Launch button goes through launchLoaded. */
    function launch(card) {
      beginSortie(card);
      goFlying();
    }
    function launchLoaded(card) {
      const c = CONTRACTS[card.type];
      const sheet = brandSheet(run.faction, {
        code: run.sorties + 2,
        list: [
          ['Contract', c.name],
          ['Theatre', `${THEATRES[run.act].name} · act ${ACT_NAMES[run.act]}`],
          ['Terrain', terrainName(card.terrain || pickTerrain(card.type, card.seed, run.act))],
          ['Airframe', `${AIRFRAMES[run.airframe].name} · ${SPECIALS[run.special].name}`],
        ],
        status: 'building the theatre',
      });
      loading(sheet, 900, () => beginSortie(card), goFlying);
    }
    function beginSortie(card) {
      run.inSortie = true;
      save();
      overlay.hide();
      baseEl.hidden = true;
      show = null;
      startSortie(card);
    }
    function goFlying() {
      hideLoad();
      state = 'flying';
      hud.el.hidden = false;
      acc = 0;
      pendingFire = false;
      mouse.gun = false;
      camFwd.copy(player.fwd);
      camUp.copy(UP);
      camera.fov = camFov = 68;
      camera.updateProjectionMatrix();
      audio.start();
      root.focus({ preventScroll: true });
      mouse.dx = mouse.dy = 0;
      aimAtNose();
      captureMouse();
    }

    function finishSortie() {
      if (state !== 'flying') return;
      const s = sortie;
      state = 'over';
      hud.el.hidden = true;
      mouse.gun = false;
      run.inSortie = false;
      if (s.card.custom) {
        const down = !player.alive;
        const won = s.status === 'won';
        const reason = down ? s.downReason || 'Shot down' : s.failReason || 'The contract failed';
        const backRun = savedRun;
        run = backRun;
        savedRun = null;
        return overlay.show({
          kicker: 'Single mission',
          title: s.contract.name,
          text: `${won ? 'Contract complete.' : `${reason}.`} ${s.kills} kill${s.kills === 1 ? '' : 's'} in ${kit.formatTime(s.time)}.`,
          stats: [
            ['Kills', s.kills],
            ['Time', kit.formatTime(s.time)],
            ['Terrain', terrainName(s.terrain)],
          ],
          buttons: [
            { label: 'Mission generator', primary: true, onClick: () => showMissionGen() },
            { label: 'Main menu', onClick: () => showTitle() },
          ],
        });
      }
      if (!player.alive) {
        run.kills += s.kills;
        run.earned += s.bounties;
        return endRun(false, s.downReason || 'Shot down');
      }
      const won = s.status === 'won';
      const boss = CONTRACTS[s.type].boss;
      const pay = won ? round10(s.card.pay * stats.credits) : 0;
      run.credits += pay + s.bounties;
      run.earned += pay + s.bounties;
      run.kills += s.kills;
      run.sorties += 1;
      run.hp = Math.max(1, Math.round(player.hp));
      const lost = s.wings.filter((u) => u.hp <= 0).map((u) => u.name);
      run.wingmen = run.wingmen.filter((w) => !lost.includes(w.name));
      if (won || !boss) run.step += 1;
      run.board = null;
      run.shop = null;
      let actDone = false;
      if (run.step >= STEPS_PER_ACT) {
        run.step = 0;
        run.act += 1;
        actDone = true;
      }
      save();
      const victory = run.act >= 3;
      const next = () => {
        if (victory) return endRun(true);
        if (won && actDone) return rewardPick();
        enterBase();
      };
      overlay.show({
        kicker: won ? 'Contract complete' : 'Contract failed',
        title: s.contract.name,
        text: `${won ? (boss ? 'The act is yours. The Combine pulls back to its next line.' : 'Paid in full.') : `${s.failReason || 'The contract failed'}. No contract pay, but bounties still count.`} ${s.kills} kill${s.kills === 1 ? '' : 's'}.`,
        stats: [
          ['Pay', fmt(pay)],
          ['Bounties', fmt(s.bounties)],
          ['Hull', `${run.hp}/${stats.maxHp}`],
          ['Credits', fmt(run.credits)],
        ],
        content: lost.length ? h('p', { class: 'ct-note ct-note--bad' }, `Lost: ${lost.join(' and ')}.`) : null,
        buttons: [{ label: victory ? 'Finish' : won && actDone ? 'Choose a reward' : 'Back to base', primary: true, onClick: next }],
      });
    }

    /** After each boss: the hull is repaired and one upgrade of three is free. */
    function rewardPick() {
      const r = rng(run.seed + run.sorties * 131 + 77);
      const offers = offerMods(r, 3);
      const after = () => enterBase(`Act ${ACT_NAMES[run.act]}: ${THEATRES[run.act].name}`);
      run.hp = computeStats().maxHp;
      save();
      if (!offers.length) return after();
      const list = h(
        'div',
        { class: 'ct-pick' },
        offers.map((id) =>
          h(
            'button',
            { class: 'ct-pickcard', type: 'button', 'data-mod': id, onclick: () => {
              applyMod(id);
              save();
              after();
            } },
            h('strong', {}, MOD[id].name),
            h('span', {}, MOD[id].text),
            MOD[id].rarity > 1 ? h('em', {}, 'Rare') : null,
          ),
        ),
      );
      overlay.show({ kicker: 'Act complete · hull fully repaired', title: 'Pick a free upgrade', content: list, buttons: [{ label: 'Skip', onClick: after }] });
    }

    function endRun(victory, reason) {
      const r = run;
      hideLoad();
      state = 'over';
      baseEl.hidden = true;
      hud.el.hidden = true;
      if (victory) meta.wins += 1;
      meta.bestEarned = Math.max(meta.bestEarned, r.earned);
      meta.bestAct = Math.max(meta.bestAct, Math.min(3, r.act + (victory ? 0 : 1)));
      saveMeta();
      run = null;
      storage.remove('run');
      if (!show) setShowcase();
      overlay.show({
        kicker: victory ? 'Campaign complete' : 'Run over',
        title: victory ? 'The Combine is finished' : reason || 'Shot down',
        text: victory ? 'Three theatres, three bosses, and you’re still flying. The outfit will be telling this one for years.' : `You reached Act ${ACT_NAMES[Math.min(2, r.act)]}${r.step ? `, contract ${r.step + 1}` : ''}.`,
        stats: [
          ['Earned', fmt(r.earned)],
          ['Kills', r.kills],
          ['Contracts', r.sorties],
          ['Upgrades', Object.keys(r.mods).length],
        ],
        buttons: [
          { label: 'New run', primary: true, onClick: () => chooseMaker() },
          { label: 'Menu', onClick: () => showTitle() },
        ],
      });
    }

    function showHelp(back) {
      const rows = [
        ['Mouse', 'Aim: move the circle and the jet rolls and turns to follow it. Click the view to capture the mouse; Esc frees it'],
        ['W (hold)', 'Open the throttle. It stays put; the top is afterburner'],
        ['S (hold)', 'Close the throttle. Keep holding at idle to airbrake. Left at idle, the jet slows until it stalls'],
        ['A / D or ← / →', 'Rudder: yaw left / right'],
        ['Q / E, ↑ / ↓', `Fly by hand: roll, and ${prefs.pitch === 'flight' ? '↓ pulls up' : '↑ pulls up'}. The aim follows the nose`],
        ['Space', 'Fire missile or special'],
        ['J or left click (hold)', 'Gun'],
        ['R', 'Switch missiles / special'],
        ['T or right click', 'Next target'],
        ['F', 'Flares (spoof missiles locked on you)'],
        ['MISSILE warning', 'Red markers round your jet point at each missile homing on you. Break hard as it closes in: missiles turn worse against a hard pull'],
        ['Hard turns', 'Bleed speed, and so do climbs. Each jet turns best at one speed: BEST TURN, beside the throttle'],
        ['LOW SPEED, STALL', 'Too slow, or pulled too hard: the wing lets go. Open the throttle and let the nose drop'],
        ['C', 'Chase or nose camera'],
        ['P or Esc', 'Pause · M mutes'],
      ];
      const table = h('dl', { class: 'ct-brief ct-keys' }, rows.map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, b))));
      const rules = h(
        'div',
        {},
        table,
        h(
          'p',
          { class: 'ct-note' },
          'Pick a contract, fly it, get paid. Hull damage carries over between contracts, so repair in the hangar. You fly for one manufacturer all run, and only its jets, special weapons and parts are for sale. Its flagship is the big prize: save hard and you can fly it by the middle of the run, but every part and every other jet you buy (there is no trade-in) puts it further off. Lock on (the diamond turns red) before you fire; aces dodge missiles fired at them head-on, so get behind them. Each act is seven contracts and a boss, and beating the boss repairs you and gives a free upgrade. Get shot down and the run is over.',
        ),
      );
      overlay.show({ title: 'How to fly', content: rules, buttons: [{ label: 'Back', primary: true, onClick: back }] });
    }

    // Single-mission generator: lets the user pick terrain, biome, weather, contract and jet
    // straight from the main menu without disturbing any saved campaign run.
    let savedRun = null;
    const genCfg = {
      contract: 'sweep',
      terrain: 'massif',
      mix: '',
      biome: 'mediterranean',
      weather: 'underdeck',
      act: 0,
      airframe: 'wren',
    };
    const biomeLabel = (id) => (id === 'temperate' ? 'Temperate' : BIOMES[id].name);
    function launchCustomMission(cfg) {
      const seed = Math.floor(Math.random() * 1e9);
      const af = AIRFRAMES[cfg.airframe] || AIRFRAMES.wren;
      if (!savedRun) savedRun = run;
      run = {
        seed,
        act: cfg.act,
        step: 0,
        credits: 0,
        earned: 0,
        kills: 0,
        sorties: 0,
        faction: af.faction,
        airframe: cfg.airframe,
        special: af.special,
        hp: af.hp,
        mods: {},
        wingmen: [],
        board: null,
        shop: null,
        inSortie: false,
        custom: true,
      };
      setHouse(af.faction);
      const card = {
        type: cfg.contract,
        threat: cfg.act + 1,
        seed,
        pay: 0,
        mod: cfg.weather === 'storm' ? 'storm' : null,
        terrain: { type: cfg.terrain, mix: cfg.mix || null, biome: cfg.biome },
        weatherId: cfg.weather,
        custom: true,
      };
      loading(
        brandSheet(af.faction, {
          code: 99,
          list: [
            ['Mission', CONTRACTS[cfg.contract].name],
            ['Terrain', terrainName(card.terrain)],
            ['Weather', cfg.weather],
            ['Airframe', af.name],
          ],
          status: 'building sortie',
        }),
        700,
        () => {
          startSortie(card);
          state = 'loading';
        },
        () => {
          state = 'flying';
          hud.el.hidden = false;
          hud.set('kills', 0);
          hud.set('credits', fmt(0));
          hud.set('time', '0:00');
          captureMouse();
        },
      );
    }
    function showMissionGen() {
      const allowedBiomes = Object.keys(TERRAIN_BIOMES[genCfg.terrain] || BIOMES);
      if (!allowedBiomes.includes(genCfg.biome)) genCfg.biome = allowedBiomes[0];
      const allowedMix = genCfg.biome === 'mediterranean' ? ['flatlands'] : (TERRAIN_MIX[genCfg.terrain] || []);
      if (genCfg.mix && !allowedMix.includes(genCfg.mix)) genCfg.mix = '';
      const biomeWeathers = [...new Set(BIOME_WEATHERS[genCfg.biome] || [])];
      if (!WEATHER_TYPES[genCfg.weather]) genCfg.weather = biomeWeathers[0] || 'clear';

      const row = (label, items, active, onPick) =>
        h(
          'div',
          { class: 'kit-option' },
          h('span', { class: 'kit-option__label' }, label),
          h(
            'div',
            { class: 'kit-seg', style: 'flex-wrap:wrap' },
            items.map(([id, text]) =>
              h(
                'button',
                {
                  class: 'kit-seg__btn',
                  type: 'button',
                  role: 'radio',
                  'aria-checked': String(id === active),
                  onclick: () => {
                    onPick(id);
                    showMissionGen();
                  },
                },
                text,
              ),
            ),
          ),
        );

      const content = h(
        'div',
        { class: 'kit-options ct-gen', style: 'border-top:0;padding-top:0;margin-bottom:0' },
        row('Contract', Object.entries(CONTRACTS).map(([id, c]) => [id, c.name]), genCfg.contract, (id) => (genCfg.contract = id)),
        row('Terrain', Object.entries(TERRAINS).map(([id, t]) => [id, t.name]), genCfg.terrain, (id) => {
          genCfg.terrain = id;
          const nextBiomes = Object.keys(TERRAIN_BIOMES[id] || BIOMES);
          if (!nextBiomes.includes(genCfg.biome)) genCfg.biome = nextBiomes[0];
          const nextWeathers = BIOME_WEATHERS[genCfg.biome] || [];
          if (!nextWeathers.includes(genCfg.weather)) genCfg.weather = nextWeathers[0] || 'cumulus';
          genCfg.mix = '';
        }),
        row('Modifier', allowedBiomes.map((id) => [id, biomeLabel(id)]), genCfg.biome, (id) => {
          genCfg.biome = id;
          const nextWeathers = BIOME_WEATHERS[id] || [];
          if (!nextWeathers.includes(genCfg.weather)) genCfg.weather = nextWeathers[0] || 'cumulus';
          genCfg.mix = '';
        }),
        row('Blend', [['', 'None'], ...allowedMix.map((id) => [id, TERRAINS[id].name])], genCfg.mix, (id) => (genCfg.mix = id)),
        row(
          'Weather',
          Object.keys(WEATHER_TYPES).map((id) => [id, biomeWeathers.includes(id) ? id : `${id}*`]),
          genCfg.weather,
          (id) => (genCfg.weather = id),
        ),
        row('Theatre', ACT_NAMES.map((n, i) => [i, `${n} · ${THEATRES[i].name.replace(/^The /, '')}`]), genCfg.act, (id) => (genCfg.act = id)),
        row('Airframe', Object.entries(AIRFRAMES).map(([id, a]) => [id, a.name]), genCfg.airframe, (id) => (genCfg.airframe = id)),
      );

      overlay.show({
        kicker: 'Single mission',
        title: 'Mission generator',
        text: 'Pick any valid terrain and modifier from the matrix. Weathers marked * are outside this modifier’s usual pool.',
        content,
        buttons: [
          { label: 'Launch mission', primary: true, onClick: () => launchCustomMission(genCfg) },
          { label: 'Back', onClick: () => showTitle() },
        ],
      });
    }

    function showTitle() {
      hideLoad();
      setHouse('contrail');
      state = 'menu';
      baseEl.hidden = true;
      hud.el.hidden = true;
      if (!show || show.preview) setShowcase();
      const buttons = [];
      if (run) buttons.push({ label: `Continue · Act ${ACT_NAMES[run.act]}`, primary: true, onClick: (v) => (applyPrefs(v), enterBase()) });
      buttons.push({
        label: 'New run',
        primary: !run,
        onClick: (v) => {
          applyPrefs(v);
          if (!run) return chooseMaker();
          overlay.show({
            title: 'Start over?',
            text: 'Your run in progress will be abandoned.',
            buttons: [
              { label: 'Start a new run', primary: true, onClick: () => {
                run = null;
                storage.remove('run');
                chooseMaker();
              } },
              { label: 'Back', onClick: () => showTitle() },
            ],
          });
        },
      });
      buttons.push({ label: 'Single mission', onClick: (v) => (applyPrefs(v), showMissionGen()) });
      buttons.push({ label: 'How to fly', onClick: (v) => (applyPrefs(v), showHelp(showTitle)) });
      buttons.push({ label: 'Back to menu', onClick: exit });
      overlay.show({
        kicker: 'Arcade jet combat · roguelite',
        title: 'Contrail',
        text: 'Sign with an arms maker, fly its jets on mercenary contracts across three theatres, and take down each act’s boss. One life per run.',
        content: h(
          'div',
          { class: 'ct-houses' },
          h('span', { class: 'ct-houses__k' }, run ? 'Flying for' : 'Contractors'),
          run ? lockup(run.faction, { size: 'sm' }) : [lockup('korvan', { size: 'sm' }), lockup('lyrae', { size: 'sm' })],
        ),
        stats: [
          ['Best earned', fmt(meta.bestEarned)],
          ['Runs', meta.runs],
          ['Wins', meta.wins],
        ],
        options: prefOptions(),
        buttons,
      });
      addFilterControls();
      const t = overlay.el.querySelector('.kit-title');
      if (t) t.prepend(markSvg('contrail', 'ct-mark ct-title-mark'));
    }

    // ================================================================ start
    applyQuality();
    let startNote = null;
    if (run && (!run.mods || !AIRFRAMES[run.airframe])) {
      run = null; // an unreadable save
      storage.remove('run');
    }
    if (run && run.inSortie) {
      // Closed mid-sortie: that contract counts as failed.
      run.inSortie = false;
      if (run.step < STEPS_PER_ACT - 1) run.step += 1;
      run.board = null;
      run.shop = null;
      save();
      startNote = 'Your last contract was abandoned mid-flight and counts as failed.';
    }
    // Boot: Contrail's brand sheet while the first theatre and the hangar pictures are made.
    setHouse('contrail');
    loading(
      brandSheet('contrail', {
        code: 0,
        list: [
          ['Contractors', 'Korvan · Lyrae'],
          ['Airframes', String(Object.keys(AIRFRAMES).length)],
          ['Theatres', THEATRES.map((t) => t.name).join(' · ')],
        ],
        status: 'loading',
      }, h('div', { class: 'ct-sheet__houses' }, lockup('korvan', { size: 'sm' }), lockup('lyrae', { size: 'sm' }))),
      1100,
      () => {
        setShowcase();
        for (const id of Object.keys(AIRFRAMES)) planeThumb(id);
      },
      () => {
        showTitle();
        if (startNote) kit.toast(root, startNote, 3200);
      },
    );
    mainLoop.start();

    if (DEBUG) {
      window.__contrail = {
        get state() {
          return state;
        },
        get run() {
          return run;
        },
        get meta() {
          return meta;
        },
        get sortie() {
          return sortie;
        },
        get player() {
          return player;
        },
        get units() {
          return units;
        },
        get missiles() {
          return missiles;
        },
        get stats() {
          return stats;
        },
        renderer,
        fighterMesh,
        /** The other model builders, for screenshots. */
        models: { bomberMesh, groundMesh, leviathanMesh, bastionMesh },
        /** The game's tables, read-only by convention. */
        data: { AIRFRAMES, FACTIONS, SPECIALS, MODS, MARKS },
        newRun,
        enterBase,
        /** Fly a contract straight away: type, threat 1-3, optional modifier, terrain and seed.
         *  terrain is an archetype id, 'mountains>coast' for a blend, or omitted to pick one. */
        fly(type, threat = 1, mod = null, terrain = null, seed = 12345 + threat) {
          if (!run) newRun('wren');
          const card = { type, threat, mod, pay: CONTRACTS[type].base, seed };
          if (terrain) {
            // 'canyon', 'mountains>coast' or with a biome, 'desert:canyon>mountains'.
            const [biome, shape] = terrain.includes(':') ? terrain.split(':') : ['temperate', terrain];
            const [t, mix] = shape.split('>');
            card.terrain = { type: t, mix: mix || null, biome };
          }
          launch(card);
          return card;
        },
        /** Seed the sim's dice (null: back to Math.random). Seed before fly() to repeat a sortie exactly. */
        seedDice(seed) {
          rand = seed === null ? Math.random : rng(seed);
        },
        /** Run the simulation for `seconds` without rendering, optionally on autopilot. */
        simulate(seconds, { auto = true, god = false } = {}) {
          autopilot = auto;
          godMode = god;
          const n = Math.round(seconds / DT);
          for (let i = 0; i < n && state === 'flying'; i++) stepSim(DT);
          autopilot = false;
          godMode = false;
          return { state, status: sortie && sortie.status, time: sortie && sortie.time, hp: player && player.hp, kills: sortie && sortie.kills };
        },
        killTargets() {
          for (const u of units.slice()) {
            if (!u.alive || !u.isTarget || u.team !== 'red' || u.dying) continue;
            u.shielded = null;
            damage(u, 1e6, player);
          }
        },
        press(code) {
          onKey({ code, repeat: false });
        },
        set autopilot(v) {
          autopilot = v;
        },
        /** Put the aim point `right` and `up` radians off the nose (null: on the nose). */
        aimOff(right = 0, up = 0) {
          aimAtNose();
          aim.yaw -= right;
          aim.pitch = clamp(aim.pitch + up, -AIM_PITCH, AIM_PITCH);
          setAimDir();
        },
        get aim() {
          return aim.dir.clone();
        },
        terrainInfo() {
          return { ...terrainSpec, name: terrainName(terrainSpec), water: waterShare(), details: sortie && sortie.details };
        },
        heightAt: (x, z) => heightAt(x, z),
        get terrainMesh() {
          return terrain;
        },
        get detailGroup() {
          return detailGroup;
        },
        pickTerrain,
        openWaterAt: (x, z) => openWaterAt(x, z),
        /** Hit the player for `amount`, landing at a world point (for the damage outline). */
        hurt: (amount, at = null) => damage(player, amount, null, 'test', at),
        /** Land a player missile of `dmg` on unit `u`, as if it had flown there. */
        missileHit: (u, dmg = MISSILE.dmg) => detonate({ dmg, owner: player, kind: 'player', pos: u.pos.clone() }, u),
        findSeaLane: (seed, length = 5000) => findSeaLane(rng(seed), length),
        /** Override the keyboard: { pitch, roll, yaw } in -1..1 (pitch +1 raises the nose), or null. */
        set stick(v) {
          debugStick = v;
        },
        /** Fire an enemy ('enemy') or SAM ('sam') missile at the player from a world position. */
        shootAtPlayer(from, kind = 'enemy', o = {}) {
          const P = kind === 'sam' ? SAM_MISSILE : ENEMY_MISSILE;
          const pos = V(from[0], from[1], from[2]);
          const shooter = units.find((u) => u.team === 'red' && u.alive) || { team: 'red', pos };
          const dir = tmpV.copy(player.pos).sub(pos).normalize().clone();
          const m = launchMissile(shooter, player, { speed: P.speed, turn: P.turn, dmg: P.dmg, life: P.life, kind, from: pos, dir, ...o });
          if (kind !== 'sam') m.speed = 260; // launched from a fighter, not from the ground
          return missiles.length;
        },
        set god(v) {
          godMode = v;
        },
        ground: (x, z) => groundAt(x, z),
        /** Draw the current view once, waiting for the GPU (for frame timing). */
        camera,
        drawFrame() {
          drawScene();
          const gl = renderer.getContext();
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        },
        setCamera(mode) {
          camMode = mode;
        },
        /** Effects, for screenshots and tests. */
        fx: {
          explosion,
          flak,
          shock,
          flare,
          aim,
          sunDir: skyUniforms.sunDir.value,
          clouds: {
            get count() {
              return clouds.count;
            },
            get puffs() {
              return cloudPuffs;
            },
            depthAt: cloudDepthAt,
            get mode() {
              return cloudMode;
            },
            /** Cloud shelves and strips as [x, y, z, halfW, halfL, rotY, density]. */
            get shelves() {
              return cloudDeckShelves;
            },
            wind: cloudU.wind.value,
            time: fxU.time,
            veil: veilU.veil,
            mesh: clouds.mesh,
            sheetMesh: cloudSheets.mesh,
          },
          get mist() {
            return mistShrouds.count;
          },
          get haze() {
            return haze.count;
          },
          get fire() {
            return fire.count;
          },
          /** Incoming-missile markers showing, and where. */
          get threats() {
            return threats.filter((t) => t.g.visible).map((t) => ({ x: t.g.position.x, y: t.g.position.y, z: t.g.position.z, scale: t.g.scale.x }));
          },
          quake,
          shakeFrom,
          get shadow() {
            return dropShadow.visible ? shadowU.shadowAmt.value : 0;
          },
          get cone() {
            return vapourCone.visible ? coneU.coneAmt.value : 0;
          },
          get bullets() {
            return bullets;
          },
          get treeLine() {
            return treeLineAt;
          },
          get roads() {
            return debugRoadPts;
          },
          /** The ground shader's field settings for the current map, and each vertex's field weight. */
          get fields() {
            return { uniforms: fieldU, farm: terrain && terrain.geometry.getAttribute('farm').array };
          },
          /** Every tree as [x, y, z, kind]: kind is the batch, e.g. 'conifer' or 'grove-broad'. */
          trees() {
            const out = [];
            const m = new THREE.Matrix4();
            for (const o of detailGroup.children) {
              const kind = /^(.*)-far$/.exec(o.userData.foliage || '');
              if (!o.isInstancedMesh || !kind || kind[1] === 'bush') continue;
              for (let i = 0; i < o.count; i++) {
                o.getMatrixAt(i, m);
                out.push([m.elements[12], m.elements[13], m.elements[14], kind[1]]);
              }
            }
            return out;
          },
          /** The densest patch of trees near the middle (for screenshots). */
          forest() {
            let best = { n: -1, x: 0, z: 0 };
            const list = [];
            for (const o of detailGroup.children) {
              if (!o.isInstancedMesh || !/-far$/.test(o.userData.foliage || '')) continue;
              const m = new THREE.Matrix4();
              for (let i = 0; i < o.count; i++) {
                o.getMatrixAt(i, m);
                list.push(m.elements[12], m.elements[14]);
              }
            }
            for (let i = 0; i < list.length; i += 18) {
              if (Math.abs(list[i]) > 6000 || Math.abs(list[i + 1]) > 6000) continue;
              let n = 0;
              for (let k = 0; k < list.length; k += 2) if (Math.abs(list[k] - list[i]) < 150 && Math.abs(list[k + 1] - list[i + 1]) < 150) n++;
              if (n > best.n) best = { n, x: list[i], z: list[i + 1] };
            }
            return best;
          },
          foliage: {
            get meshes() {
              return detailGroup.children.filter((o) => o.userData.foliage).map((o) => ({ kind: o.userData.foliage, count: o.count, tris: o.geometry.index.count / 3 }));
            },
          },
        },
        /** The screen filter: whether it is on and how many lines the 3D view is drawn at. */
        get view() {
          return { filter: retroOn(), lines: viewLines(), screen: bufSize.y };
        },
        hudText,
        textWidth,
      };
    }

    return () => {
      mainLoop.stop();
      releaseMouse();
      observer.disconnect();
      audio.stop();
      clearWorld();
      clearDetails();
      if (terrain) terrain.geometry.dispose();
      for (const g of geoCache.values()) g.dispose();
      for (const m of matCache.values()) m.dispose();
      for (const d of disposables) d.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      if (DEBUG) delete window.__contrail;
    };
  },
});
