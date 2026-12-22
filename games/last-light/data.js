// Last Light: every number worth tuning, in one place. Metres, seconds and hit points throughout.
(function (G) {
  'use strict';

  // ---------------------------------------------------------------- the player
  const PLAYER = {
    speed: 6.2,
    hp: 100,
    r: 0.42,
    pickup: 2.6,
    grace: 0.5, // seconds of safety after a hit
    dash: { speed: 27, time: 0.17, cd: 2.2, grace: 0.32 },
    lamp: { range: 15, life: 130 }, // life: seconds a full lamp lasts
    slots: 4,
    passives: 4,
    maxLevel: 5,
    rerolls: 2,
    // Staying put. free: seconds before you are hunted. per: seconds for each step up after that. heat: difficulty
    // added per step. worth: what a kill pays meanwhile. step: seconds won back by each new piece of ground.
    linger: { free: 40, per: 30, heat: 1.1, worth: 0.15, step: 8 },
    late: 9, // minutes before the difficulty starts to climb faster
  };
  const xpNeeded = (level) => Math.round(5 + (level - 1) * 2.6 + Math.pow(level - 1, 2) * 0.25);

  // ---------------------------------------------------------------- the three worlds
  // crowd: how many creatures are about, compared with the planet. wake: walking back over ground you left more
  // than `after` seconds ago wakes a pack of `pack` ahead of you.
  const WORLDS = {
    planet: {
      name: 'The Surface',
      grade: 'Easy',
      blurb: 'Wide plains, random weather, animals that outrun you',
      goal: { need: 3, thing: 'monolith', verb: 'Wake', charge: [50, 75, 100] },
      crowd: 0.8,
      tough: 0.8,
      wake: { after: 7, pack: 7, line: 'Burrows open where you have already been' },
      mix: [
        ['mite', 0, 10],
        ['runner', 0.4, 4],
        ['ray', 1.6, 1.8],
        ['maw', 1.2, 1],
        ['strider', 2, 0.7],
        ['worm', 2.6, 1],
        ['ram', 3.4, 1.1],
      ],
      pack: ['runner', 'mite'],
      boss: 'matriarch',
    },
    caves: {
      name: 'The Underworks',
      grade: 'Medium',
      blurb: 'Caverns, passages, spiders and golems',
      goal: { need: 3, thing: 'engine', verb: 'Start', charge: [55, 85, 115] },
      crowd: 0.7,
      tough: 0.92,
      wake: { after: 9, pack: 7, line: 'Eggs hatch where you have already been' },
      mix: [
        ['hatchling', 0, 10],
        ['shard', 0.6, 4],
        ['spider', 1.8, 1.5],
        ['golem', 3.2, 0.7],
        ['watcher', 0, 0], // engines wake these
      ],
      pack: ['hatchling', 'hatchling', 'shard'],
      boss: 'heart',
    },
    station: {
      name: 'The Derelict',
      grade: 'Hard',
      blurb: 'Halls, ducts and robots still following orders',
      goal: { need: 3, thing: 'reactor', verb: 'Restart', charge: [60, 95, 130] },
      crowd: 0.62,
      tough: 1.05,
      patience: 1.5, // longer before you are hunted: halls are slow going
      wake: { after: 14, pack: 4, line: 'Vents burst where you have already been' },
      mix: [
        ['drone', 0, 9],
        ['welder', 0.4, 4],
        ['warden', 1.4, 2],
        ['sentry', 2.2, 1.2],
        ['loader', 3.8, 0.5],
      ],
      pack: ['welder', 'drone'],
      boss: 'overseer',
    },
  };

  // Planet weather. The rules are applied in sim.js by id.
  const WEATHER = [
    { id: 'fog', name: 'Fog', rule: 'Your lamp reaches less far, and so do their eyes' },
    { id: 'rain', name: 'Rain', rule: 'Lightning jumps further, fire dies sooner' },
    { id: 'snow', name: 'Snow', rule: 'You leave tracks, and they follow them' },
    { id: 'dust', name: 'Dust storm', rule: 'The wind shoves you and bends your shots' },
    { id: 'clear', name: 'Clear night', rule: 'You can see a long way, and so can they' },
    { id: 'spores', name: 'Spores', rule: 'Whatever you kill bursts and hurts its neighbours' },
    { id: 'acid', name: 'Acid rain', rule: 'When it pours, get close to rock or ruins' },
    { id: 'ash', name: 'Ash fall', rule: 'Your lamp drains faster, but power cells turn up more often' },
  ];

  // ---------------------------------------------------------------- creatures
  // r: body size. fly: 1 goes over props and gaps, 2 goes over walls too. ai: how it moves (see AI in sim.js).
  const FOES = {
    mite: { name: 'Mite', hp: 9, speed: 3.5, dmg: 6, xp: 1, r: 0.45, ai: 'chase' },
    runner: { name: 'Runner', hp: 17, speed: 6.9, dmg: 7, xp: 1, r: 0.6, ai: 'pack' },
    ray: { name: 'Ray', hp: 26, speed: 5.2, dmg: 5, xp: 2, r: 0.7, ai: 'swoop', fly: 2, drain: 9 },
    maw: { name: 'Maw', hp: 60, speed: 0, dmg: 14, xp: 3, r: 0.8, ai: 'plant' },
    strider: { name: 'Strider', hp: 85, speed: 3, dmg: 14, xp: 4, r: 0.8, ai: 'graze', fly: 2 },
    worm: { name: 'Burrower', hp: 95, speed: 5.4, dmg: 14, xp: 5, r: 1, ai: 'burrow', fly: 2 },
    ram: { name: 'Ram', hp: 150, speed: 2.7, dmg: 18, xp: 6, r: 1.3, ai: 'charge', big: true, rush: 13, wind: 0.8 },

    hatchling: { name: 'Hatchling', hp: 8, speed: 4.3, dmg: 5, xp: 1, r: 0.45, ai: 'chase' },
    shard: { name: 'Shard', hp: 32, speed: 3, dmg: 10, xp: 2, r: 0.65, ai: 'chase', merge: true },
    spider: { name: 'Broodmother', hp: 130, speed: 3.4, dmg: 15, xp: 6, r: 1.25, ai: 'web' },
    golem: { name: 'Golem', hp: 300, speed: 2.1, dmg: 18, xp: 9, r: 1.4, ai: 'hurl', big: true, armour: 3 },
    watcher: { name: 'Watcher', hp: 95, speed: 2.3, dmg: 9, xp: 5, r: 0.8, ai: 'beam' },

    drone: { name: 'Drone', hp: 11, speed: 4.9, dmg: 5, xp: 1, r: 0.5, ai: 'chase', fly: 1 },
    welder: { name: 'Welder', hp: 32, speed: 3.6, dmg: 11, xp: 2, r: 0.65, ai: 'chase' },
    warden: { name: 'Warden', hp: 85, speed: 3, dmg: 13, xp: 4, r: 0.65, ai: 'chase', shield: true },
    sentry: { name: 'Sentry', hp: 80, speed: 2.1, dmg: 9, xp: 5, r: 0.85, ai: 'gun' },
    loader: { name: 'Loader', hp: 420, speed: 2.4, dmg: 22, xp: 12, r: 1.4, ai: 'charge', big: true, rush: 9.5, wind: 1, armour: 2 },

    matriarch: { name: 'The Matriarch', hp: 5200, speed: 6, dmg: 22, xp: 60, r: 2.6, ai: 'matriarch', fly: 2, boss: true },
    heart: { name: 'The Engine Heart', hp: 6800, speed: 2.5, dmg: 24, xp: 60, r: 2.4, ai: 'heart', big: true, boss: true, armour: 3 },
    overseer: { name: 'The Overseer', hp: 7600, speed: 2.6, dmg: 20, xp: 60, r: 1.7, ai: 'overseer', fly: 1, boss: true },
  };

  // ---------------------------------------------------------------- weapons
  // Arrays run from level 1 to level 5. At level 3 you choose path a or b.
  const WEAPONS = {
    rivet: {
      name: 'Rivet Gun',
      info: 'Shoots the nearest thing your lamp can see.',
      a: { name: 'Splitters', info: 'Every hit forks into two smaller rivets.' },
      b: { name: 'Long rivets', info: 'Rivets go straight through everything in line.' },
      cd: [0.8, 0.72, 0.64, 0.57, 0.5],
      dmg: [12, 15, 18, 22, 27],
      n: [1, 1, 2, 2, 3],
    },
    saws: {
      name: 'Saw Drones',
      info: 'Blades that circle you.',
      a: { name: 'Wide orbit', info: 'A wide, slow ring that hits harder.' },
      b: { name: 'Tight orbit', info: 'A close ring that hits three times as often.' },
      dmg: [12, 15, 18, 22, 27],
      n: [2, 3, 3, 4, 5],
      r: [2.7, 2.9, 3.1, 3.3, 3.6],
      spin: [2.7, 2.9, 3.1, 3.3, 3.6],
    },
    coolant: {
      name: 'Coolant Vent',
      info: 'Hurts and chills everything around you. Chilled things are slow and take 25% more damage.',
      a: { name: 'Flash freeze', info: 'Freezes them solid for a second.' },
      b: { name: 'Cold front', info: 'Also rolls a wall of cold into the thickest crowd.' },
      cd: [3.2, 3, 2.7, 2.4, 2.1],
      dmg: [14, 18, 23, 28, 34],
      r: [4.4, 4.9, 5.5, 6.1, 6.8],
    },
    coil: {
      name: 'Arc Coil',
      info: 'Lightning that jumps from target to target.',
      a: { name: 'Overload', info: 'The last jump explodes.' },
      b: { name: 'Leech', info: 'Locks on to one target, drains it and heals you a little.' },
      cd: [2, 1.8, 1.6, 1.4, 1.2],
      dmg: [18, 22, 27, 33, 40],
      n: [2, 3, 3, 4, 5],
    },
    thermite: {
      name: 'Thermite Charge',
      info: 'Lobbed over cover, leaves a fire.',
      a: { name: 'Carpet', info: 'Drops a line of five.' },
      b: { name: 'Slag', info: 'Fires are wider and burn three times as long.' },
      cd: [2.5, 2.3, 2, 1.8, 1.6],
      dmg: [26, 32, 39, 47, 56],
      n: [1, 1, 2, 2, 3],
      r: [2.2, 2.4, 2.6, 2.9, 3.2],
    },
    cutter: {
      name: 'Plasma Cutter',
      info: 'Slashes to either side of you.',
      a: { name: 'Full circle', info: 'Every slash goes all the way round.' },
      b: { name: 'Follow-through', info: 'A dash slashes at once, for two and a half times the damage.' },
      cd: [1.2, 1.1, 1, 0.9, 0.8],
      dmg: [20, 25, 31, 38, 46],
      r: [3.5, 3.8, 4.1, 4.4, 4.8],
    },
    ricochet: {
      name: 'Ricochet Saw',
      info: 'Bounces off walls and rocks, stronger each time.',
      a: { name: 'Pair', info: 'Throws two.' },
      b: { name: 'Stuck fast', info: 'Sticks in the last thing it hits and keeps cutting.' },
      cd: [2.4, 2.2, 2, 1.8, 1.6],
      dmg: [15, 18, 22, 26, 31],
      n: [3, 4, 5, 6, 6],
    },
    fence: {
      name: 'Laser Fence',
      info: 'Two posts with a beam between them. Nothing on foot crosses for 4 seconds.',
      a: { name: 'High voltage', info: 'Double damage to whatever pushes against it.' },
      b: { name: 'Breaker', info: 'Bursts when it runs out.' },
      cd: [6, 5.6, 5.2, 4.8, 4.4],
      dmg: [8, 10, 13, 16, 20],
      len: [5, 5.6, 6.2, 7, 8],
    },
    seekers: {
      name: 'Seeker Swarm',
      info: 'Small drones that fly round cover to find a target.',
      a: { name: 'Hatchery', info: 'Every kill launches another.' },
      b: { name: 'Couriers', info: 'They bring scrap back to you.' },
      cd: [2.2, 2, 1.8, 1.6, 1.4],
      dmg: [16, 20, 25, 31, 38],
      n: [2, 3, 4, 5, 6],
    },
    harpoon: {
      name: 'Mag Harpoon',
      info: 'Drags one enemy back through the rest.',
      a: { name: 'Twin lines', info: 'Fires a second one behind you.' },
      b: { name: 'Barbs', info: 'What it hits keeps bleeding.' },
      cd: [3, 2.7, 2.4, 2.1, 1.9],
      dmg: [36, 46, 58, 72, 88],
    },
    flood: {
      name: 'Floodlamp',
      info: 'A burning beam that swings round to the nearest thing. More power, more reach.',
      a: { name: 'Spotlight', info: 'Long, narrow and much hotter.' },
      b: { name: 'Wide beam', info: 'Twice as wide, and it blinds and slows.' },
      dps: [22, 28, 36, 46, 58],
      r: [7, 7.6, 8.2, 9, 10],
      arc: 0.36,
    },
    sonar: {
      name: 'Sonar Ping',
      info: 'Stuns through walls and shows what is behind them.',
      a: { name: 'Echo', info: 'A second ping follows the first.' },
      b: { name: 'Resonance', info: 'Finishes off anything nearly dead.' },
      cd: [4.6, 4.2, 3.8, 3.4, 3],
      dmg: [12, 15, 18, 22, 27],
      r: [7, 8, 9, 10.5, 12],
      stun: [0.7, 0.8, 0.95, 1.1, 1.3],
    },
    mine: {
      name: 'Gravity Mine',
      info: 'Pulls a crowd into one spot, then goes off.',
      a: { name: 'Dense core', info: 'Pulls for twice as long and hits harder.' },
      b: { name: 'Cluster', info: 'Breaks into three small mines.' },
      cd: [4.2, 3.9, 3.5, 3.2, 2.8],
      dmg: [32, 40, 50, 62, 76],
      r: [4, 4.4, 4.8, 5.3, 6],
    },
    deflector: {
      name: 'Deflector',
      info: 'Turns enemy shots around. Soaks up a hit now and then, and throws it back.',
      a: { name: 'Prism', info: 'Turned shots split in three.' },
      b: { name: 'Afterimage', info: 'Leaves a decoy they chase.' },
      cd: [8, 7.2, 6.4, 5.6, 4.8],
      dmg: [45, 56, 70, 88, 110],
      r: [3.2, 3.5, 3.8, 4.1, 4.5],
    },
  };

  // Two weapons at level 5 merge into one, which frees a slot.
  const FUSIONS = {
    pinball: { name: 'Pinball Storm', from: ['rivet', 'ricochet'], info: 'Rivets that split every time they hit a wall.' },
    cryogate: { name: 'Cryo Gate', from: ['coolant', 'fence'], info: 'A wall of ice that freezes what touches it, then shatters.' },
    livewire: { name: 'Live Wire', from: ['coil', 'harpoon'], info: 'Cables stay strung from wall to wall and shock what crosses.' },
    firebugs: { name: 'Firebugs', from: ['thermite', 'seekers'], info: 'Drones that hunt, then blow up and burn.' },
    coldcutter: { name: 'Cold Cutter', from: ['cutter', 'coolant'], info: 'Slashes that chill, and shatter what was already cold.' },
    daybreak: { name: 'Daybreak', from: ['flood', 'thermite'], info: 'A beam that sets the ground alight.' },
    thunderhead: { name: 'Thunderhead', from: ['sonar', 'coil'], info: 'Lightning strikes everything the ping stuns.' },
    mirrors: { name: 'Hall of Mirrors', from: ['saws', 'deflector'], info: 'Mirrors that circle you and turn shots into homing shards.' },
    horizon: { name: 'Event Horizon', from: ['mine', 'saws'], info: 'A mine full of blades.' },
    sunlance: { name: 'Sunlance', from: ['rivet', 'flood'], info: 'One charged shot through everything in line.' },
  };

  const PASSIVES = {
    power: { name: 'Overcharge', info: '+10% damage' },
    cycle: { name: 'Fast Cycling', info: 'Weapons fire 7% sooner' },
    reach: { name: 'Wide Aperture', info: '+10% area' },
    boots: { name: 'Servo Boots', info: '+6% speed' },
    hull: { name: 'Hull Plating', info: '+20 health' },
    repair: { name: 'Repair Gel', info: '+0.4 health a second' },
    magnet: { name: 'Magnet', info: '+35% pickup range' },
    armour: { name: 'Ablative Coat', info: '1 less damage from every hit' },
    cell: { name: 'Spare Battery', info: 'The lamp lasts 25% longer and reaches 5% further' },
    dash: { name: 'Dash Coil', info: 'Dash 15% sooner, and it hurts what you pass through' },
  };

  G.LastLightData = { PLAYER, WORLDS, WEATHER, FOES, WEAPONS, FUSIONS, PASSIVES, xpNeeded };
  if (typeof module !== 'undefined') module.exports = G.LastLightData;
})(typeof window !== 'undefined' ? window : globalThis);
