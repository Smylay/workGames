// Brinkhold simulation: two holds dug into facing cliffs across a bottomless chasm.
// Plain script, no DOM: adds WorkGames.brinkhold.createMatch() and friends, so dev tests can
// run whole matches in Node.
//
// Each hold is a grid of cells in local coordinates: column 0 is deepest into the land, column
// GW-1 faces the chasm, row 0 is the top of the sky and row SKY is the lip of the cliff. The
// player's grid sits on the left of the world and the AI's is mirrored on the right, so the rules
// below are the same for both sides.
//
// Cells are open air above the land (AIR), chasm (VOID), rock (STONE), fallen rock (RUBBLE) or
// dug-out rock (OPEN). Open cells can hold a fixture (a ladder or a support beam) or part of a
// room. Rock can carry reinforcement. Crew are little people who walk the tunnels, climb ladders,
// dig, build, staff rooms, eat, sleep and carry every item from where it is made to where it is
// needed. A rock ceiling holds only within SPAN cells of a pillar (rock or a grounded beam) in
// the same row; past that it cracks and, unless a beam goes in, caves in.
(function (WG) {
  'use strict';

  // ================================================================ world
  const C = 40; // cell size in world px
  const GW = 30; // columns per hold
  const SKY = 6; // rows of air above the lip
  const ROCK = 40; // rows of rock below it
  const GH = SKY + ROCK;
  const N = GW * GH;
  const GAP = 2400; // world px between the two grids
  const WORLD_W = 2 * GW * C + GAP;
  const GROUND_Y = SKY * C;
  const BOTTOM_Y = GH * C;
  const GRAV = 260; // px/s² for shells

  const AIR = 0;
  const VOID = 1;
  const STONE = 2;
  const OPEN = 3;
  const BED = 4; // solid, outside the grid: the land behind and the wall below
  const RUBBLE = 5;
  const LADDER = 1;
  const BEAM = 2;

  const DIG_TIME = 7; // seconds for one digger to clear a cell of rock
  const RUBBLE_TIME = 3;
  const ROCK_HP = 60;
  const VEIN_HP = 80;
  const RUBBLE_HP = 30;
  const SPAN = 2; // a rock ceiling holds this many cells out from a pillar
  const REINF_SPAN = 2; // and this many more under reinforced rock
  const CRACK_TIME = 60; // seconds an unheld ceiling lasts before it comes down
  const WALK = 2.2; // cells per second
  const CLIMB = 1.4;
  const CARRY = 20; // items a crew member carries at once
  const ARRIVE = 24; // seconds between new crew while there are spare bunks
  const THIRST = 1 / 240; // of a full belly per second; one unit of water fills it
  const HUNGER = 1 / 320;
  const TIRE = 1 / 600;
  const REST_RATE = 1 / 25; // in a bunk
  const STARVE_HP = 0.6; // hp per second while parched or starving
  const SNAG_TIME = 5;
  const SNAG_STALL = 20; // seconds a hooked piece waits for an arm that is switched off or has no power before the hook lets go
  const SNAG_BREAK = 90; // ...and for an arm whose operator is only away eating or sleeping, who comes back (AI play shows breaks up to about 40 s)
  const CORRODE = 0.08; // reinforcement hp per second lost where the chasm air reaches it
  const REPAIR_RATE = 14; // hp per second for one crew member
  const REPAIR_COST = 1 / 25; // alloy per hp
  const REPAIR_KEEP = 40; // alloy that repairs leave in the stores for building: all but the core's wait while stocks are this low
  const EASE_FIRE = 0.5; // on Easy, an AI whose foe is far behind loads its guns this much slower, and sends no blimps
  const BUF = 20; // default output buffer of a producing room
  const SOLDIER_HP = 150;
  /** A crew member's full health: soldiers are drilled tougher than workers. One place, so a stronger trainee changes one line. */
  const VET_HP = 40; // what a veteran, drilled in a Training Yard, has over a soldier drilled in the barracks
  const maxHp = (cr) => (cr.sol ? SOLDIER_HP + (cr.vet ? VET_HP : 0) : 100);
  /** Crew hurt below this share of their health walk to a Sickbay, if one is working and no raider is in the hold. */
  const WARD_BELOW = 0.75;
  const SOLDIER_HIT = 14; // one blow; soldiers and raiders each strike once a second
  const RAIDER_HP = 100;
  const RAIDER_HIT = 12;
  const BLOW_EVERY = 1;
  const RAIDER_DIG = 10; // rock damage a raider does each second: a lone digger takes 6 s over a cell of plain rock, 8 over a vein
  /** The blimp that carries soldiers over the chasm: it lifts off a hold's clifftop, flies at `speed` px/s, hangs over a column of the other clifftop while the raiders rope down, then leaves. Flak can shoot it down. */
  /** A burning room: damage a second whatever its armour, a share of it to the crew inside. */
  const BURN = { dps: 5, crew: 0.4 };
  const BLIMP = { hp: 500, speed: 60, cap: 4, tech: 'airships', cost: { alloy: 60 }, y: 130, unload: 0.6, hang: 2, leave: 14, hit: 45, chance: 0.45, max: 2 };
  const DRILL_TIME = 30; // seconds a recruit drills at the barracks
  const KIT = { alloy: 25, shells: 4 }; // what a soldier is issued
  const DRAFT_MIN = 4; // workers never fall below this, or half the crew
  const SCRAP = 0.15; // alloy per second the core scrapes together while stocks are low
  const SCRAP_BELOW = 80;
  const IN_BUF = 10; // least input a producing room asks to have on hand
  /** Input a room keeps on hand: a minute of work, so one hauler's load lasts. */
  const inBuf = (s, k) => Math.max(IN_BUF, Math.min(CARRY * 1.5, Math.ceil(s.in[k] * 60)));

  const RES = ['water', 'food', 'ore', 'alloy', 'shells', 'missiles', 'crystal'];
  const START = { water: 40, food: 40, ore: 0, alloy: 500, shells: 24, missiles: 0, crystal: 0 };
  const START_CREW = 8;
  
  // mount: 'inside' needs dug-out rock (or air on solid ground), 'face' hangs on the cliff with open
  // air on the chasm side, 'clad' bolts onto anything solid. deep: underground only.
  const ROOMS = {
    core: { name: 'Command Core', w: 2, h: 2, mount: 'core', hp: 5000, armour: 8, crew: 0, power: 0, gen: 8, beds: 8, store: 400, cost: {}, text: 'The heart of the hold: stores, bunks and power. Lose it and the fight is over.' },
    geo: { name: 'Geotherm Tap', cat: 'life', w: 2, h: 1, mount: 'inside', deep: true, hp: 220, crew: 1, power: 0, gen: 6, genDepth: 0.25, cost: { alloy: 50 }, work: 18, text: 'Power from the heat of the wall. The deeper it sits, the more it makes.' },
    condenser: { name: 'Mist Condenser', cat: 'life', w: 1, h: 1, mount: 'face', hp: 90, crew: 1, power: 1, out: { water: 0.32 }, cost: { alloy: 30 }, work: 10, text: 'Combs water out of the fog that rises from the chasm.' },
    farm: { name: 'Fungus Vat', cat: 'life', w: 2, h: 1, mount: 'inside', hp: 160, crew: 1, power: 1, in: { water: 0.04 }, out: { food: 0.18 }, cost: { alloy: 40 }, work: 14, text: 'Grows food in the dark from a little water.' },
    quarters: { name: 'Bunkhouse', cat: 'life', w: 2, h: 1, mount: 'inside', hp: 160, crew: 0, power: 1, beds: 4, cost: { alloy: 40 }, work: 14, text: 'Four bunks. Tired crew sleep here, and new hands arrive while bunks are spare.' },
    depot: { name: 'Depot', cat: 'industry', w: 2, h: 1, mount: 'inside', hp: 200, crew: 0, power: 0, store: 300, cost: { alloy: 30 }, work: 12, text: 'Shelves for 300 of anything. Haulers stock it from the works and draw from it.' },
    mine: { name: 'Mine Shaft', cat: 'industry', w: 1, h: 2, mount: 'inside', deep: true, hp: 180, crew: 1, power: 2, out: { ore: 0.4 }, vein: 0.1, cost: { alloy: 55 }, work: 16, text: 'Bores for ore. Each ore vein touching it adds more.' },
    grapple: { name: 'Grapple Arm', cat: 'industry', w: 1, h: 1, mount: 'face', hp: 100, crew: 1, power: 1, cost: { alloy: 40 }, work: 12, text: 'Catches wreckage that rises out of the chasm: small pieces on its own, rare ones when you click them.' },
    foundry: { name: 'Foundry', cat: 'industry', w: 2, h: 1, mount: 'inside', hp: 200, crew: 1, power: 3, in: { ore: 0.6 }, out: { alloy: 0.6 }, cost: { alloy: 70 }, work: 20, text: 'Smelts ore into alloy, which builds everything.' },
    shellworks: { name: 'Shell Works', cat: 'industry', w: 2, h: 1, mount: 'inside', hp: 180, crew: 1, power: 2, in: { alloy: 0.12 }, out: { shells: 0.4 }, cost: { alloy: 80 }, work: 18, text: 'Turns alloy into shells for autocannons, howitzers and breakers.' },
    lab: { name: 'Research Lab', cat: 'industry', w: 2, h: 1, mount: 'inside', hp: 160, crew: 1, power: 3, research: 1.5, cost: { alloy: 90 }, work: 22, text: 'Works out better rooms and weapons. Past the second tier it burns a little crystal.' },
    missilefab: { name: 'Missile Fab', cat: 'industry', w: 2, h: 2, mount: 'inside', hp: 240, crew: 2, power: 5, in: { alloy: 0.12, crystal: 0.01 }, out: { missiles: 0.05 }, buf: 8, cost: { alloy: 140, crystal: 3 }, work: 28, text: 'Builds guided missiles from alloy and a little crystal.' },
    plate: { name: 'Armour Plate', cat: 'defence', w: 1, h: 1, mount: 'clad', hp: 320, armour: 6, crew: 0, power: 0, cost: { alloy: 20 }, work: 6, text: 'A slab of armour. Bolt it beside or above what needs shelter. Guns can’t fire through it.' },
    flak: { name: 'Flak Point', cat: 'defence', w: 1, h: 1, mount: 'face', hp: 110, armour: 2, crew: 1, power: 3, range: 520, cool: 0.7, intercept: { blimps: true }, cost: { alloy: 70, crystal: 1 }, work: 16, text: 'Shoots down incoming shells and missiles nearby.' },
    heavyflak: { name: 'Heavy Flak', cat: 'defence', w: 2, h: 2, mount: 'face', hp: 260, armour: 3, crew: 2, power: 6, range: 760, cool: 1.0, intercept: { blimps: true, volley: 2, mul: 1.5, hit: 70 }, cost: { alloy: 190, crystal: 2 }, work: 30, text: 'Twin flak guns with a long reach: two shots a volley, better odds on every kind of round, and rough on blimps.' },
    pointdef: { name: 'Point Defence', cat: 'defence', w: 1, h: 1, mount: 'face', hp: 100, armour: 2, crew: 1, power: 4, range: 300, cool: 0.25, intercept: { kinds: ['missile', 'cluster', 'emp', 'fire', 'bomblet'], mul: 1.6 }, cost: { alloy: 90, crystal: 1 }, work: 18, text: 'A rapid-fire gun that swats missiles, pulse rounds, fire shells and cluster bomblets close in. Cannot touch a heavy shell or a blimp.' },
    autocannon: { name: 'Autocannon', cat: 'weapons', w: 1, h: 1, mount: 'face', hp: 100, armour: 2, crew: 1, power: 1, reload: 2, mag: { shells: 12 }, ammo: { shells: 1 }, shot: 'shell', dmg: 14, spread: 0.028, speed: 560, cost: { alloy: 50 }, work: 14, text: 'Quick, cheap and inaccurate. Armour shrugs most of it off.' },
    howitzer: { name: 'Howitzer', cat: 'weapons', w: 2, h: 2, mount: 'face', hp: 240, armour: 4, crew: 2, power: 3, reload: 8, mag: { shells: 16 }, ammo: { shells: 4 }, shot: 'heavy', dmg: 75, splash: 0.45, rockMul: 1.5, spread: 0.022, speed: 470, cost: { alloy: 160 }, work: 30, text: 'Heavy shells that smash a room and its neighbours. 4 shells a shot.' },
    missile: { name: 'Missile Rack', cat: 'weapons', w: 1, h: 2, mount: 'face', hp: 160, armour: 3, crew: 1, power: 2, reload: 18, salvo: 2, mag: { missiles: 4 }, ammo: { missiles: 1 }, shot: 'missile', dmg: 60, pen: 2, spread: 0.006, speed: 430, cost: { alloy: 150, crystal: 3 }, work: 24, text: 'Guided missiles that punch through two cells. Rarely miss.' },
    breaker: { name: 'Rock Breaker', cat: 'weapons', w: 2, h: 2, mount: 'face', hp: 260, armour: 4, crew: 2, power: 4, reload: 12, mag: { shells: 24 }, ammo: { shells: 6 }, shot: 'breaker', dmg: 45, splash: 0.8, radius: 2, rockMul: 5, spread: 0.018, speed: 430, cost: { alloy: 220, crystal: 6 }, work: 34, text: 'A siege mortar that shatters rock and beams: bring their halls down on them.' },
    twincannon: { name: 'Twin Cannon', cat: 'weapons', w: 1, h: 2, mount: 'face', hp: 150, armour: 2, crew: 1, power: 2, reload: 2.2, salvo: 2, mag: { shells: 20 }, ammo: { shells: 1 }, shot: 'shell', dmg: 14, spread: 0.03, speed: 560, cost: { alloy: 100 }, work: 20, text: 'Two barrels on one mount: a pair of shells a burst, nearly twice an Autocannon’s fire for twice the price. It burns through shells.' },
    mortar: { name: 'Lob Mortar', cat: 'weapons', w: 1, h: 1, mount: 'face', hp: 120, armour: 2, crew: 1, power: 1, reload: 5, mag: { shells: 10 }, ammo: { shells: 2 }, shot: 'heavy', dmg: 38, splash: 0.5, rockMul: 1.2, spread: 0.032, speed: 300, indirect: true, cost: { alloy: 90 }, work: 18, text: 'Lobs light shells in a high arc. It fires indirectly: armour plate or rock over its muzzle does not silence it, as it does a gun.' },
    cluster: { name: 'Cluster Rack', cat: 'weapons', w: 1, h: 2, mount: 'face', hp: 160, armour: 3, crew: 1, power: 2, reload: 14, mag: { missiles: 3 }, ammo: { missiles: 1 }, shot: 'cluster', dmg: 24, splash: 0.35, bomblets: 7, scatter: 80, spread: 0.012, speed: 380, cost: { alloy: 150, crystal: 3 }, work: 24, text: 'A missile that bursts over the target into seven bomblets. Flak that catches it before the burst stops all seven.' },
    buster: { name: 'Bunker Buster', cat: 'weapons', w: 2, h: 2, mount: 'face', hp: 280, armour: 5, crew: 2, power: 5, reload: 16, mag: { shells: 20 }, ammo: { shells: 8 }, shot: 'buster', dmg: 110, splash: 0.5, rockMul: 2.5, depth: 5, spread: 0.016, speed: 420, cost: { alloy: 280, crystal: 8 }, work: 36, text: 'A shell that burrows up to five cells into the rock, then goes off: deep halls and cores that other guns only dent. It stops early on a room or an open hall.' },
    railgun: { name: 'Rail Gun', cat: 'weapons', w: 2, h: 2, mount: 'face', hp: 280, armour: 5, crew: 2, power: 12, reload: 13, shot: 'beam', dmg: 130, pen: 6, fall: 0.85, pierce: true, spread: 0.003, cost: { alloy: 320, crystal: 12 }, work: 40, text: 'A slug that ignores room armour and rock reinforcement, and loses little as it goes: six cells deep, no ammo, a lot of power. Reinforced cover will not stop it.' },
    lance: { name: 'Ion Lance', cat: 'weapons', w: 2, h: 2, mount: 'face', hp: 260, armour: 4, crew: 2, power: 14, reload: 11, shot: 'beam', dmg: 170, pen: 4, spread: 0.004, cost: { alloy: 260, crystal: 10 }, work: 38, text: 'A beam that burns through four cells. No ammo, but hungry for power.' },
    incendiary: { name: 'Fire Mortar', cat: 'weapons', w: 1, h: 1, mount: 'face', hp: 120, armour: 2, crew: 1, power: 1, reload: 8, mag: { shells: 8 }, ammo: { shells: 2 }, shot: 'fire', dmg: 14, splash: 0.4, rockMul: 0.5, burn: 14, spread: 0.034, speed: 300, indirect: true, seek: 'exposed', cost: { alloy: 110 }, work: 20, text: 'Lobs fire shells in a high arc. The room it lands on and its neighbours burn for 14 seconds, whatever their armour. Anyone at a burning room puts it out twice as fast. Fires indirectly, like a mortar.' },
    emp: { name: 'EMP Pod', cat: 'weapons', w: 1, h: 2, mount: 'face', hp: 140, armour: 2, crew: 1, power: 3, reload: 22, mag: { missiles: 2 }, ammo: { missiles: 1 }, shot: 'emp', dmg: 6, rockMul: 0.3, stun: { t: 9, r: 2 }, spread: 0.012, speed: 380, seek: 'stun', cost: { alloy: 140, crystal: 4 }, work: 24, text: 'A pulse that passes through rock: every room within two cells of where it lands, buried ones too, stops for 9 seconds. A stopped generator stops making power. It does almost no damage, and a room it has stopped shrugs off the next pulse for as long again.' },
    arc: { name: 'Arc Projector', cat: 'weapons', w: 2, h: 2, mount: 'face', hp: 240, armour: 3, crew: 2, power: 10, reload: 9, shot: 'beam', dmg: 70, pen: 1, rockMul: 0.25, arc: { chain: 2, jump: 3.5, stun: 2.5, mul: 0.6 }, spread: 0.004, seek: 'line', cost: { alloy: 300, crystal: 9 }, work: 36, text: 'Lightning that ignores armour. It strikes the first room it meets, then arcs to the two nearest rooms, and stops all three for 2.5 seconds. Rock grounds it: cover stops it dead. No ammo, a lot of power.' },
  };
  // The bunker rooms: wider and taller than the first nineteen, so a hold has a few big halls and not only closets.
  // A hall dug into rock is held up by rock within SPAN cells either side, which is exactly four cells wide: a
  // 4x2 room needs no prop, anything wider needs a beam behind it. The AI builds the 4x2 and 3x2 ones; its galleries
  // are two rows high, so it leaves the tall ones (1x3, 2x3, 3x3) to you.
  Object.assign(ROOMS, {
    barracks: { name: 'Barracks', cat: 'life', w: 4, h: 2, mount: 'inside', hp: 340, crew: 0, power: 2, beds: 12, drill: true, cost: { alloy: 110 }, work: 26, text: 'Twelve bunks in one long hall, and the drill ground where workers become soldiers. Four cells wide: rock or a beam must stand within two cells of each end.' },
    hydro: { name: 'Hydroponics Hall', cat: 'life', w: 4, h: 2, mount: 'inside', hp: 300, crew: 2, power: 3, in: { water: 0.12 }, out: { food: 0.6 }, cost: { alloy: 150 }, work: 30, text: 'Racks of fungus under lamps: the food of over three Fungus Vats for two hands instead of three.' },
    fogcol: { name: 'Fog Column', cat: 'life', w: 1, h: 3, mount: 'face', hp: 140, crew: 1, power: 2, out: { water: 0.85 }, cost: { alloy: 80 }, work: 18, text: 'A tall comb on the cliff face that drinks the fog: the water of nearly three Mist Condensers for one hand.' },
    geoplant: { name: 'Geothermal Plant', cat: 'life', w: 3, h: 2, mount: 'inside', deep: true, hp: 320, crew: 2, power: 0, gen: 16, genDepth: 0.3, cost: { alloy: 140 }, work: 28, text: 'A turbine hall over a deep heat well: the power of three Geotherm Taps for two hands.' },
    reactor: { name: 'Deep Reactor', cat: 'life', w: 3, h: 3, mount: 'inside', deep: true, hp: 420, armour: 3, crew: 3, power: 0, gen: 36, genDepth: 0.3, cost: { alloy: 300, crystal: 8 }, work: 44, text: 'A sealed reactor hall bored into the deepest rock, three rows tall. The most power a hold can make in one room.' },
    vault: { name: 'Vault', cat: 'industry', w: 2, h: 3, mount: 'inside', hp: 560, armour: 5, crew: 0, power: 0, store: 800, cost: { alloy: 110 }, work: 30, text: 'A tall armoured strongroom for 800 of anything. It takes a lot to crack and needs no crew.' },
    smelter: { name: 'Smelter Hall', cat: 'industry', w: 4, h: 2, mount: 'inside', hp: 320, crew: 2, power: 7, in: { ore: 1.8 }, out: { alloy: 1.8 }, buf: 40, cost: { alloy: 200 }, work: 36, text: 'A furnace hall that smelts as much as three Foundries with two hands and less power. It eats ore fast: put it beside the mines.' },
    armoury: { name: 'Armoury', cat: 'industry', w: 3, h: 2, mount: 'inside', hp: 300, armour: 2, crew: 2, power: 4, in: { alloy: 0.3 }, out: { shells: 1 }, buf: 40, cost: { alloy: 170 }, work: 32, text: 'Presses shells at two and a half times a Shell Works, for two hands.' },
    institute: { name: 'Research Institute', cat: 'industry', w: 3, h: 2, mount: 'inside', hp: 300, crew: 2, power: 7, research: 4.2, cost: { alloy: 230 }, work: 36, text: 'Works out the next tier nearly three times as fast as a Research Lab. Burns crystal like one.' },
    bulkhead: { name: 'Bulkhead', cat: 'defence', w: 1, h: 3, mount: 'clad', hp: 1000, armour: 7, crew: 0, power: 0, cost: { alloy: 55 }, work: 14, text: 'A tall armoured wall three cells high. Bolt it where shells will land.' },
    reactiveplate: { name: 'Reactive Plate', cat: 'defence', w: 1, h: 1, mount: 'clad', hp: 280, armour: 4, cap: 30, crew: 0, power: 0, cost: { alloy: 60, crystal: 1 }, work: 12, text: 'A plate with a crumple layer: no single hit takes more than 30 off it, however hard. Fire and arcs ignore the layer, and light guns find the plain Armour Plate tougher.' },
    shieldproj: { name: 'Shield Projector', cat: 'defence', w: 2, h: 2, mount: 'inside', hp: 240, armour: 3, crew: 1, power: 12, shield: { r: 4, cap: 700, regen: 25, delay: 5, down: 12, pulse: 50, fire: 40 }, cost: { alloy: 260, crystal: 6 }, work: 40, text: 'Throws a field over every room within four cells: it soaks shells, rockets and beams until its charge runs out, then drops for a while and starts again from empty. Pulses and fire shells are turned away too, at a cost. It does nothing for rock, fire already burning, soldiers inside or a cave-in, and a stopped, unmanned or unpowered projector holds no field.' },
    beacon: { name: 'Decoy Beacon', cat: 'defence', w: 1, h: 1, mount: 'face', hp: 60, armour: 0, crew: 0, power: 0, decoy: 16, cost: { alloy: 30 }, work: 6, text: 'A cheap blinking mast that draws the enemy’s own-pick fire away from your guns. They stop falling for it once a few have been shot down. A shot someone aimed by hand still goes where it was told.' },
    sentry: { name: 'Sentry Gun', cat: 'defence', w: 2, h: 1, mount: 'inside', hp: 160, armour: 2, crew: 0, power: 3, sentry: { range: 6, hit: 8, cool: 0.5 }, cost: { alloy: 120 }, work: 24, text: 'A bolted-down gun that needs no crew: it shoots any raider it can walk to within six cells of itself, about as hard as a soldier. It does nothing for a raider still digging in, and a stopped or unpowered one holds its fire.' },
    battery: { name: 'Battery Bank', cat: 'life', w: 2, h: 2, mount: 'inside', hp: 220, armour: 2, crew: 0, power: 0, battery: { cap: 400, rate: 12 }, cost: { alloy: 110 }, work: 22, text: 'Cells that store surplus power and give it back when the hold runs short: up to 400 stored, 12 a second in or out. Banks share one pool. A stopped or switched-off bank neither charges nor gives.' },
    reclaimer: { name: 'Deep Well', cat: 'life', w: 2, h: 1, mount: 'inside', deep: true, hp: 180, armour: 1, crew: 1, power: 3, out: { water: 0.34 }, depthGain: 0.05, cost: { alloy: 70 }, work: 16, text: 'Draws groundwater out of the deep rock: a little more than a Mist Condenser, and 5% more for every row it sits below the lip. Buried, so no gun can see it.' },
    refinery: { name: 'Crystal Refinery', cat: 'industry', w: 3, h: 2, mount: 'inside', hp: 280, armour: 2, crew: 2, power: 5, in: { ore: 1.0 }, out: { crystal: 0.045 }, buf: 30, cost: { alloy: 170 }, work: 30, text: 'Cooks ore down into crystal when the veins run dry: about twenty ore to a crystal. It eats a Mine Shaft\u2019s worth of ore two and a half times over, so feed it from spare mines.' },
    mess: { name: 'Mess Hall', cat: 'life', w: 3, h: 2, mount: 'inside', hp: 260, crew: 1, power: 2, mess: { arrive: 0.5 }, cost: { alloy: 90 }, work: 22, text: 'Hot meals and a long table: while it is staffed and powered, new hands arrive half again as fast (every 16 s, not 24) as long as there are spare bunks, water and food. Halls do not stack.' },
    assembly: { name: 'Assembly Line', cat: 'industry', w: 4, h: 2, mount: 'inside', hp: 300, armour: 1, crew: 2, power: 6, assembly: { build: 0.5 }, cost: { alloy: 160 }, work: 32, text: 'Jigs and gantries: while it is staffed and powered, every build in the hold goes up half again as fast. Lines do not stack.' },
    sickbay: { name: 'Sickbay', cat: 'life', w: 3, h: 2, mount: 'inside', hp: 200, armour: 1, crew: 0, power: 3, ward: { beds: 2, rate: 2.5 }, cost: { alloy: 100 }, work: 22, text: 'Two cots and a medic\u2019s kit that run on power alone, with no crew to post: while it is working, a hand or soldier hurt below three quarters of their health walks in and mends 3 HP a second (six times the usual half) until fully well. It does nothing during a raid, and a stopped, switched-off or unpowered one sends its patients back out.' },
    yard: { name: 'Training Yard', cat: 'life', w: 3, h: 2, mount: 'inside', hp: 240, armour: 1, crew: 0, power: 3, yard: { rate: 2 }, cost: { alloy: 120 }, work: 24, text: 'A drill ground on a power feed, with no one to run it: while it is working, recruits drill twice as fast, and those who finish there are veterans with 40 more health. The Barracks still has to stand.' },
    magazine: { name: 'Magazine', cat: 'industry', w: 2, h: 1, mount: 'inside', hp: 320, armour: 4, crew: 0, power: 3, feed: { range: 6, rate: 3, cap: { shells: 80, missiles: 16 } }, cost: { alloy: 90 }, work: 20, text: 'An armoured ammunition store with a feed belt, needing no crew: while it is working it loads every gun within six cells, three rounds a second, with no one carrying a shell. Haulers stock it, and the guns it can feed stop asking for hauling while it has their ammunition.' },
    seismic: { name: 'Seismic Sensor', cat: 'defence', w: 1, h: 1, mount: 'inside', deep: true, hp: 100, armour: 1, crew: 0, power: 1, sensor: { warn: 35 }, cost: { alloy: 50 }, work: 10, text: 'Geophones pinned into the rock: while it is powered a tremor is announced 35 seconds before it strikes, instead of 5, time enough to beam open ceilings and clear a dig. It changes nothing else. Several sensors give no more warning than one.' },
    drone: { name: 'Drone Bay', cat: 'defence', w: 2, h: 1, mount: 'inside', hp: 160, armour: 1, crew: 0, power: 4, drone: { range: 6, rate: 5 }, cost: { alloy: 140 }, work: 28, text: 'Repair drones that need no crew: while powered they mend the most damaged room within six cells, 5 HP a second (one crew member does 14), paying alloy from the stores. They leave a room a crew member is already mending, and do nothing for rock, beams or ladders.' },
    mesh: { name: 'Anti-Dig Mesh', cat: 'defence', w: 2, h: 1, mount: 'inside', hp: 120, armour: 1, crew: 0, power: 0, mesh: { r: 3, slow: 0.3 }, cost: { alloy: 70 }, work: 14, text: 'Wire and bolted plate laid in the roof: a raider digging within three cells of it does under a third of the damage to the rock. Your own crew, shells and shafts are not slowed. Meshes do not stack.' },
  });
  // Fixtures go in a single open cell; reinforcement goes on rock.
  const FIX = {
    ladder: { name: 'Ladder', cat: 'structure', hp: 60, cost: { alloy: 4 }, work: 3, text: 'Crew can only climb on ladders. Drag to lay a run.' },
    beam: { name: 'Support Beam', cat: 'structure', hp: 180, cost: { alloy: 12 }, work: 6, text: 'A steel prop from floor to ceiling. Rock ceilings hold two cells either side of a beam or a rock wall.' },
    reinforce: { name: 'Reinforcement', cat: 'structure', hp: 240, armour: 6, cost: { alloy: 16 }, work: 8, text: 'Bolts armour onto rock. Soaks fire, lets the ceiling under it reach two cells further, and rusts where the chasm air gets at it.' },
  };
  const isFix = (t) => !!FIX[t];
  const specOf = (t) => ROOMS[t] || FIX[t];
  const ORDER = ['core', 'geo', 'geoplant', 'reactor', 'battery', 'condenser', 'fogcol', 'reclaimer', 'farm', 'hydro', 'quarters', 'mess', 'sickbay', 'barracks', 'yard', 'depot', 'vault', 'magazine', 'plate', 'bulkhead', 'reactiveplate', 'shieldproj', 'beacon', 'sentry', 'mesh', 'drone', 'seismic', 'foundry', 'smelter', 'refinery', 'mine', 'grapple', 'shellworks', 'armoury', 'lab', 'institute', 'missilefab', 'assembly', 'flak', 'heavyflak', 'pointdef', 'autocannon', 'twincannon', 'mortar', 'incendiary', 'howitzer', 'missile', 'cluster', 'emp', 'breaker', 'buster', 'lance', 'arc', 'railgun'];
  const PRI = Object.fromEntries(ORDER.map((t, i) => [t, i]));

  // ================================================================ research: a tree of nodes
  // A hold starts with the basic rooms and a few fixtures. Everything else sits behind a node, and a node opens
  // once the nodes it needs are done, so the tree widens as you go. Labs put their points into one project at a
  // time (progress on the others is kept). `legacy` is the old linear tier a node's rooms used to sit at: it
  // maps saves from before the tree, and the pace tools report against it.
  /** Branches of the tree, left to right on the research screen. */
  const BRANCHES = {
    engineering: { name: 'Engineering', colour: '#d6a85a' },
    life: { name: 'Life', colour: '#6fd08c' },
    power: { name: 'Power', colour: '#ffd34a' },
    industry: { name: 'Industry', colour: '#e8884a' },
    ordnance: { name: 'Ordnance', colour: '#ff6e4a' },
    guided: { name: 'Guided', colour: '#ff5a8a' },
    defence: { name: 'Defence', colour: '#6aa7ff' },
    raiding: { name: 'Raiding', colour: '#b58aff' },
  };
  const TECH = {
    bracing: { name: 'Rock Bolting', branch: 'engineering', needs: [], cost: 90, legacy: 2, effect: 'bracing', text: 'Bolt patterns that hold reinforcement half as hard again: 1.5× the armour and the hit points, on rock already reinforced too.' },
    strongroom: { name: 'Strongroom', branch: 'engineering', needs: ['bracing'], cost: 80, legacy: 1, unlocks: ['vault'], text: 'Poured and bolted halls for stores that must not be cracked.' },
    fogcomb: { name: 'Fog Combs', branch: 'life', needs: [], cost: 60, legacy: 1, unlocks: ['fogcol'], text: 'Tall combs for the cliff face: the water of nearly three condensers.' },
    hydroponics: { name: 'Hydroponics', branch: 'life', needs: ['fogcomb'], cost: 100, legacy: 2, unlocks: ['hydro'], text: 'Lamp-lit racks for food by the hall instead of by the vat.' },
    drill: { name: 'Drill Yard', branch: 'life', needs: [], cost: 100, legacy: 1, unlocks: ['barracks'], text: 'Long bunk halls with a drill ground: twelve bunks, and workers who train as soldiers.' },
    geoplants: { name: 'Geothermal Plants', branch: 'power', needs: ['bracing'], cost: 150, legacy: 2, unlocks: ['geoplant'], text: 'Turbine halls over deep heat wells.' },
    reactors: { name: 'Deep Reactors', branch: 'power', needs: ['geoplants'], cost: 300, crystal: true, legacy: 3, unlocks: ['reactor'], text: 'Sealed reactor halls in the deepest rock. Research burns a little crystal.' },
    smelting: { name: 'Smelter Halls', branch: 'industry', needs: [], cost: 130, legacy: 2, unlocks: ['smelter'], text: 'Furnace halls that smelt ore at three Foundries’ pace.' },
    armoury: { name: 'Armoury Presses', branch: 'industry', needs: ['smelting'], cost: 140, legacy: 2, unlocks: ['armoury'], text: 'Shell presses at two and a half times a Shell Works.' },
    missilery: { name: 'Missile Fabrication', branch: 'industry', needs: ['smelting'], cost: 120, legacy: 2, unlocks: ['missilefab'], text: 'Guided missiles from alloy and a little crystal.' },
    institute: { name: 'Research Institute', branch: 'industry', needs: ['smelting'], cost: 160, legacy: 2, unlocks: ['institute'], text: 'A bigger lab: nearly three times the research of a Research Lab.' },
    howitzers: { name: 'Heavy Ordnance', branch: 'ordnance', needs: [], cost: 120, legacy: 2, unlocks: ['howitzer'], text: 'Heavy shells that smash a room and its neighbours.' },
    siege: { name: 'Siege Mortars', branch: 'ordnance', needs: ['howitzers', 'bracing'], cost: 250, crystal: true, legacy: 3, unlocks: ['breaker'], text: 'Mortars that shatter rock and beams. Research burns a little crystal.' },
    guidance: { name: 'Missile Guidance', branch: 'guided', needs: ['missilery'], cost: 150, legacy: 2, unlocks: ['missile'], text: 'Racks for guided missiles that punch through two cells.' },
    ionics: { name: 'Ionics', branch: 'guided', needs: ['guidance', 'reactors'], cost: 350, crystal: true, legacy: 3, unlocks: ['lance'], text: 'The Ion Lance: a beam through four cells, hungry for the power only a reactor gives. Research burns a little crystal.' },
    twinguns: { name: 'Twin Mounts', branch: 'ordnance', needs: [], cost: 110, legacy: 4, unlocks: ['twincannon'], text: 'Paired barrels on one mount: a pair of shells a burst.' },
    mortars: { name: 'Lob Mortars', branch: 'ordnance', needs: ['howitzers'], cost: 140, legacy: 4, unlocks: ['mortar'], text: 'Light mortars that fire in a high arc, so armour over the muzzle does not silence them.' },
    bunkerbusters: { name: 'Bunker Busters', branch: 'ordnance', needs: ['siege'], cost: 300, crystal: true, legacy: 4, unlocks: ['buster'], text: 'Shells that burrow up to five cells into rock before they go off. Research burns a little crystal.' },
    clusters: { name: 'Cluster Warheads', branch: 'guided', needs: ['guidance'], cost: 200, crystal: true, legacy: 4, unlocks: ['cluster'], text: 'Missiles that burst over the target into bomblets. Research burns a little crystal.' },
    railguns: { name: 'Rail Guns', branch: 'guided', needs: ['ionics'], cost: 420, crystal: true, legacy: 4, unlocks: ['railgun'], text: 'A slug that ignores armour and reinforced rock, six cells deep. Research burns a little crystal.' },
    incendiaries: { name: 'Fire Shells', branch: 'ordnance', needs: ['mortars'], cost: 260, legacy: 4, unlocks: ['incendiary'], text: 'Mortar shells that set what they hit alight. Crew at a burning room put it out twice as fast.' },
    emps: { name: 'Pulse Coils', branch: 'guided', needs: ['guidance'], cost: 220, crystal: true, legacy: 4, unlocks: ['emp'], text: 'A pod whose pulse stops every room near it, through rock, for nine seconds. Research burns a little crystal.' },
    arcs: { name: 'Arc Capacitors', branch: 'power', needs: ['reactors'], cost: 380, crystal: true, legacy: 4, unlocks: ['arc'], text: 'Lightning that ignores armour, arcs to neighbouring rooms and stops them. Grounds out in rock. Research burns a little crystal.' },
    bulkheads: { name: 'Bulkheads', branch: 'defence', needs: ['bracing'], cost: 90, legacy: 1, unlocks: ['bulkhead'], text: 'Tall armoured walls for where shells will land.' },
    reactivearmour: { name: 'Reactive Armour', branch: 'defence', needs: ['bulkheads', 'smelting'], cost: 200, legacy: 4, unlocks: ['reactiveplate'], text: 'Plates with a crumple layer: no one hit can take more than a sliver off them.' },
    shields: { name: 'Ion Shields', branch: 'defence', needs: ['reactors', 'bulkheads'], cost: 320, crystal: true, legacy: 4, unlocks: ['shieldproj'], text: 'A projected field over the rooms round it that soaks shells until it breaks. Hungry for power. Research burns a little crystal.' },
    batteries: { name: 'Battery Banks', branch: 'power', needs: ['geoplants'], cost: 140, legacy: 4, unlocks: ['battery'], text: 'Cells that store surplus power for the moments the hold runs short.' },
    aquifers: { name: 'Deep Wells', branch: 'life', needs: ['fogcomb'], cost: 110, legacy: 4, unlocks: ['reclaimer'], text: 'Pumps that draw groundwater out of deep rock: a safe water source that no gun can see.' },
    refining: { name: 'Crystal Refining', branch: 'industry', needs: ['smelting'], cost: 170, legacy: 4, unlocks: ['refinery'], text: 'Cook ore down into crystal when the veins run dry. Needs no crystal to research.' },
    messhalls: { name: 'Mess Halls', branch: 'life', needs: ['drill'], cost: 110, legacy: 4, unlocks: ['mess'], text: 'A long table and hot meals: new hands arrive half again as fast.' },
    assembly: { name: 'Assembly Lines', branch: 'industry', needs: ['smelting', 'bracing'], cost: 160, legacy: 4, unlocks: ['assembly'], text: 'Jigs and gantries that put every build in the hold up half again as fast.' },
    medicine: { name: 'Field Medicine', branch: 'life', needs: ['hydroponics'], cost: 130, legacy: 4, unlocks: ['sickbay'], text: 'Cots and a medic\u2019s kit on a power feed: hurt crew heal six times as fast.' },
    drones: { name: 'Repair Drones', branch: 'engineering', needs: ['batteries'], cost: 210, legacy: 4, unlocks: ['drone'], text: 'Crewless drones that mend damaged rooms nearby, paid for in alloy.' },
    veterans: { name: 'Veteran Drill', branch: 'life', needs: ['drill'], cost: 150, legacy: 4, unlocks: ['yard'], text: 'A drill ground on a power feed: recruits train twice as fast and graduate as veterans, tougher than the usual soldier.' },
    magazines: { name: 'Ammunition Stores', branch: 'industry', needs: ['armoury'], cost: 150, legacy: 4, unlocks: ['magazine'], text: 'Armoured stores with a feed belt: guns within six cells load themselves from it, and need no hauler for their ammunition.' },
    flaktech: { name: 'Flak', branch: 'defence', needs: [], cost: 100, legacy: 2, unlocks: ['flak'], text: 'Points on the cliff that shoot down shells and missiles, and raiders’ blimps.' },
    flakbatteries: { name: 'Flak Batteries', branch: 'defence', needs: ['flaktech', 'bracing'], cost: 220, legacy: 4, unlocks: ['heavyflak'], text: 'Twin barrels on a bolted mount: a longer reach, two shots a volley, and a real chance against blimps.' },
    pointguns: { name: 'Point Guns', branch: 'defence', needs: ['flaktech', 'missilery'], cost: 180, legacy: 4, unlocks: ['pointdef'], text: 'Rapid-fire guns that swat rockets, pulse rounds and fire shells close in.' },
    decoys: { name: 'Decoy Beacons', branch: 'defence', needs: ['flaktech'], cost: 90, legacy: 4, unlocks: ['beacon'], text: 'Cheap blinking masts that draw the enemy’s own-pick fire.' },
    sentries: { name: 'Sentry Guns', branch: 'defence', needs: ['drill', 'bulkheads'], cost: 170, legacy: 4, unlocks: ['sentry'], text: 'Bolted-down guns that shoot raiders in the hold with no crew to man them.' },
    seismics: { name: 'Seismology', branch: 'defence', needs: ['bracing'], cost: 90, legacy: 4, unlocks: ['seismic'], text: 'Listening posts in the bedrock that hear a tremor coming half a minute before the ground moves.' },
    antidig: { name: 'Anti-Dig Mesh', branch: 'defence', needs: ['bulkheads'], cost: 130, legacy: 4, unlocks: ['mesh'], text: 'Wire in the roof that slows a raider digging down toward your hold to a third of the pace.' },
    airships: { name: 'Airships', branch: 'raiding', needs: ['drill'], cost: 120, legacy: 2, effect: 'airships', text: 'Blimps that carry soldiers over the chasm to dig into the other hold.' },
  };
  for (const id in TECH) {
    TECH[id].id = id;
    TECH[id].unlocks = TECH[id].unlocks || [];
  }
  const TECH_IDS = Object.keys(TECH);
  /** Which node unlocks a room or fixture type: types missing here are there from the start. */
  const TECH_OF = {};
  for (const id of TECH_IDS) for (const t of TECH[id].unlocks) TECH_OF[t] = id;
  /** How many steps from a root a node sits (the row it is drawn on). */
  function techDepth(id) {
    let d = 0;
    for (const n of TECH[id].needs) d = Math.max(d, techDepth(n) + 1);
    return d;
  }
  const hasTech = (F, id) => !!F.tech[id];
  const unlocked = (F, type) => !TECH_OF[type] || !!F.tech[TECH_OF[type]];
  const needsText = (type) => `Needs research: ${TECH[TECH_OF[type]].name}`;
  /** Not done, and every node it needs is. */
  const techAvail = (F, id) => !!TECH[id] && !F.tech[id] && TECH[id].needs.every((n) => F.tech[n]);
  /** Nodes whose rooms use crystal, or that burn it to research: the hold should be catching wreckage. */
  function needCrystal(F) {
    if (F.project && TECH[F.project] && TECH[F.project].crystal) return true;
    for (const id in F.tech) {
      if (TECH[id].crystal) return true;
      for (const t of TECH[id].unlocks) if (specOf(t).cost.crystal) return true;
    }
    return false;
  }
  const researchNeedsCrystal = (F) => !!(F.project && TECH[F.project] && TECH[F.project].crystal && !F.tech[F.project]);
  /** What the labs should start on when nothing is chosen: the AI follows its own order; anyone else takes the cheapest open node. */
  function nextTech(F) {
    if (F.ai) {
      if (F.stats.raided > 0 && techAvail(F, 'drill')) return 'drill';
      return (F.ai.doc ? F.ai.doc.order : AI_TECH).find((id) => techAvail(F, id)) || null;
    }
    let best = null;
    for (const id of TECH_IDS) if (techAvail(F, id) && (!best || TECH[id].cost < TECH[best].cost)) best = id;
    return best;
  }
  /** Point the labs at the next node when they have none, and say so. */
  function pickProject(M, F) {
    F.project = nextTech(F);
    if (F.project) M.events.push({ t: 'techPick', side: F.side, id: F.project });
  }
  /** The player (or a test) picks the node the labs work on. Progress on other nodes stays banked. */
  function setProject(F, id) {
    if (!techAvail(F, id)) return false;
    F.project = id;
    return true;
  }
  function techDone(M, F, id) {
    const node = TECH[id];
    F.tech[id] = true;
    delete F.tprog[id];
    if (node.effect === 'bracing') for (let i = 0; i < N; i++) if (F.reinf[i] > 0) F.reinf[i] *= 1.5;
    if (F.project === id) F.project = null;
    M.events.push({ t: 'tech', side: F.side, id });
    pickProject(M, F);
  }
  /** Hand a hold nodes outright, with no event and no one-off effects (tests, and saves from before the tree). 'all' for every node. */
  function grantTech(F, ids) {
    for (const id of ids === 'all' ? TECH_IDS : [].concat(ids)) {
      if (!TECH[id]) throw new Error(`no such research: ${id}`);
      F.tech[id] = true;
      delete F.tprog[id];
      if (F.project === id) F.project = null;
    }
  }
  /** The nodes a save from the linear-tier days had, given its tier. */
  const techForTier = (tier) => TECH_IDS.filter((id) => TECH[id].legacy <= tier);
  const BUILDABLE = ['ladder', 'beam', 'reinforce', ...ORDER.filter((t) => t !== 'core')];

  // `cover` is the rock over YOUR core, `foeCover` the rock over theirs. They run opposite ways on purpose: on Easy you
  // are buried deep and they are nearly in the open, on Hard the other way round.
  const DIFFS = {
    easy: { name: 'Easy', cover: 5, foeCover: 2, income: 0.65, aim: 1.7, think: 4, ceasefire: 900, snag: 0.35, react: [10, 20], jitter: 6, ease: true },
    normal: { name: 'Normal', cover: 3, foeCover: 3, income: 1, aim: 1.2, think: 2.5, ceasefire: 720, snag: 0.6, react: [5, 10], jitter: 3 },
    hard: { name: 'Hard', cover: 2, foeCover: 5, income: 1.25, aim: 0.9, think: 1.5, ceasefire: 540, snag: 0.9, react: [2, 5], jitter: 1 },
  };

  const idx = (c, r) => r * GW + c;
  const colOf = (i) => i % GW;
  const rowOf = (i) => (i / GW) | 0;
  const inGrid = (c, r) => c >= 0 && r >= 0 && c < GW && r < GH;
  const isRockK = (k) => k === STONE || k === BED || k === RUBBLE;

  // ================================================================ random
  function rngFrom(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  /** Match-level random numbers with their state in M.rs, so a saved match carries on the same way. */
  function rand(M) {
    M.rs = (M.rs + 0x6d2b79f5) >>> 0;
    let t = M.rs;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function gauss(M) {
    return (rand(M) + rand(M) + rand(M) + rand(M) - 2) * 1.2;
  }

  // ================================================================ terrain
  /** The cliff and its veins. Both sides get the same wall, mirrored, so the fight is fair. */
  function makeTerrain(seed, cover) {
    const rng = rngFrom(seed * 9301 + 49297);
    const face = new Int8Array(ROCK); // rock spans columns 0 .. face[r]-1 of rock row r
    let f = GW - 6 - (rng() < 0.5 ? 1 : 0);
    for (let r = 0; r < ROCK; r++) {
      if (r > 1) {
        const x = rng();
        if (x < 0.2) f -= 1;
        else if (x < 0.46) f += 1;
        f = Math.max(GW - 9, Math.min(GW - 2, f));
      }
      face[r] = f;
    }
    const land = face[0];
    // The core is buried in the wall near the top corner, `cover` cells of rock on the chasm side and
    // on top. The first gallery runs on the same two rows, from the core back into the land.
    const gal0 = SKY + cover;
    let thin = GW;
    for (let r = gal0 - 1; r <= gal0 + 2; r++) thin = Math.min(thin, face[r - SKY]); // the face is jagged: take its thinnest
    const coreC = thin - cover - 2;
    const coreR = gal0;
    const shaft = coreC - 4;
    const open = [];
    for (let r = gal0; r <= gal0 + 1; r++) for (let c = shaft - 3; c < coreC + 2; c++) open.push(idx(c, r)); // hall, then the core's own cells
    const ladders = [idx(shaft, gal0), idx(shaft, gal0 + 1)];
    const beams = [idx(shaft - 2, gal0), idx(shaft - 2, gal0 + 1), idx(shaft + 2, gal0), idx(shaft + 2, gal0 + 1)];
    const keep = new Set();
    for (const i of open) for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) keep.add(idx(colOf(i) + dc, rowOf(i) + dr));
    const vein = new Uint8Array(N);
    const isRock = (c, r) => r >= SKY && r < GH && c >= 0 && c < face[r - SKY];
    const blobs = (kind, n, rMin, size) => {
      for (let k = 0; k < n; k++) {
        let r = rMin + Math.floor(rng() * (GH - rMin));
        let c = Math.floor(rng() * Math.max(1, face[r - SKY] - 1));
        const len = size[0] + Math.floor(rng() * (size[1] - size[0] + 1));
        for (let j = 0; j < len; j++) {
          if (isRock(c, r) && !keep.has(idx(c, r))) vein[idx(c, r)] = kind;
          const d = Math.floor(rng() * 4);
          c += d === 0 ? 1 : d === 1 ? -1 : 0;
          r += d === 2 ? 1 : d === 3 ? -1 : 0;
          r = Math.max(SKY + 1, Math.min(GH - 1, r));
          c = Math.max(0, c);
        }
      }
    };
    blobs(1, 24, SKY + 2, [3, 6]);
    blobs(2, 10, SKY + 10, [2, 4]);
    return { face, land, coreC, coreR, shaft, gal0, cover, open, ladders, beams, vein };
  }

  // ================================================================ hold
  function makeFortress(side, T, opts) {
    const F = {
      side,
      face: T.face,
      landEdge: T.land,
      shaft: T.shaft,
      gal0: T.gal0, // top row of the first gallery, which the core shares
      gals: Math.floor((GH - 3 - T.gal0) / 3) + 1,
      cover: T.cover,
      kind: new Uint8Array(N),
      rockHp: new Float32Array(N),
      vein: T.vein.slice(),
      reinf: new Float32Array(N), // reinforcement hp on rock
      fix: new Uint8Array(N), // LADDER or BEAM in an open cell
      rope: new Uint8Array(N), // a rope raiders left in a shaft they dug: crew can climb it, nobody rebuilds it, and it comes down once the raid is over
      ropes: 0, // how many cells hold one
      fixHp: new Float32Array(N),
      ground: new Uint8Array(N), // beam that stands on rock, all the way down
      weak: new Uint8Array(N), // open cell under a rock ceiling that nothing holds up
      crack: new Float32Array(N), // seconds it has been unheld
      mark: new Uint8Array(N), // dig marks
      digP: new Float32Array(N),
      roomAt: new Int32Array(N),
      planAt: new Int32Array(N), // plan id of a room, ladder or reinforcement planned in this cell
      beamAt: new Int32Array(N), // plan id of a beam planned here: beams sit behind rooms, so they get their own layer
      node: new Uint8Array(N), // cells crew can stand in
      rooms: [],
      byId: new Map(),
      nextId: 1,
      coreId: 0,
      plans: [], // blueprints: { id, type, c, r, cells, have, prog, rebuild }
      nextPlan: 1,
      crew: [],
      nextCrew: 1,
      garrison: 0, // soldiers wanted: the barracks drills workers until this many are on strength
      shellFloor: 0, // shells the guns must leave in the stores for soldiers' kits (set by the AI only; not saved)
      raid: [], // hostile units inside this hold: { id, owner, at, x, y, hp, mode, cool, target, ... }
      nextRaid: 1,
      claims: new Map(), // task key -> crew id
      tech: {}, // researched nodes: id -> true
      tprog: {}, // research points banked towards each node not yet done
      project: null, // the node the labs are working on
      power: { supply: 0, demand: 0, ratio: 1, stored: 0, cap: 0, flow: 0 },
      prod: {},
      use: {},
      totals: {},
      net: {}, // smoothed change per second of each item across the hold
      ate: {},
      beds: 0,
      arriveT: 0,
      structDirty: true,
      walkDirty: true,
      walkVer: 0,
      fields: new Map(),
      ver: 1, // bumped whenever cells, fixtures or rooms change, so the renderer can rebake
      income: opts.income || 1,
      aimMul: opts.aim || 1,
      autoTgt: 0,
      autoCell: -1, // when the auto target is rock to blast through, its cell
      autoT: 0,
      taskT: 0,
      tasks: null,
      ai: null,
      stats: { built: 0, dug: 0, shots: 0, hits: 0, dealt: 0, lost: 0, intercepts: 0, hauls: 0, carried: 0, collapses: 0, died: 0, raidsSent: 0, raided: 0, blimpsDown: 0, raidersLost: 0 },
    };
    for (let r = 0; r < GH; r++) {
      for (let c = 0; c < GW; c++) {
        const i = idx(c, r);
        if (r < SKY) F.kind[i] = c < F.landEdge ? AIR : VOID;
        else F.kind[i] = c < F.face[r - SKY] ? STONE : VOID;
        if (F.kind[i] === STONE) F.rockHp[i] = F.vein[i] ? VEIN_HP : ROCK_HP;
        else F.vein[i] = 0;
      }
    }
    for (const i of T.open) {
      F.kind[i] = OPEN;
      F.vein[i] = 0;
      F.rockHp[i] = 0;
    }
    for (const i of T.ladders) setFix(F, i, LADDER);
    for (const i of T.beams) setFix(F, i, BEAM);
    const core = addRoom(F, 'core', T.coreC, T.coreR);
    F.coreId = core.id;
    for (const k of RES) if (START[k]) core.inv[k] = START[k];
    for (let k = 0; k < START_CREW; k++) addCrew(F, T.coreC + (k % 2), T.coreR + 1);
    return F;
  }

  function kAt(F, c, r) {
    if (r < 0) return c < F.landEdge ? AIR : VOID;
    if (c < 0) return r < SKY ? AIR : BED;
    if (c >= GW) return r < SKY ? VOID : VOID;
    if (r >= GH) return c < F.face[ROCK - 1] ? BED : VOID;
    return F.kind[idx(c, r)];
  }
  const roomOn = (F, c, r) => (inGrid(c, r) ? F.roomAt[idx(c, r)] : 0);
  /** Rock or a room: what a shell stops on. */
  function solidAt(F, c, r) {
    return isRockK(kAt(F, c, r)) || roomOn(F, c, r) > 0;
  }
  const rockAt = (F, c, r) => isRockK(kAt(F, c, r));
  const isAir = (F, c, r) => {
    const k = kAt(F, c, r);
    return (k === AIR || k === VOID) && !roomOn(F, c, r);
  };
  function touch(F) {
    F.structDirty = true;
    F.walkDirty = true;
    F.ver++;
  }
  function setFix(F, i, f) {
    F.fix[i] = f;
    F.fixHp[i] = f === LADDER ? FIX.ladder.hp : f === BEAM ? FIX.beam.hp : 0;
    touch(F);
  }
  function reinfMax(F) {
    return FIX.reinforce.hp * (hasTech(F, 'bracing') ? 1.5 : 1);
  }
  function reinfArmour(F) {
    return FIX.reinforce.armour * (hasTech(F, 'bracing') ? 1.5 : 1);
  }

  function addRoom(F, type, c, r, built = 1) {
    const s = ROOMS[type];
    const room = {
      id: F.nextId++,
      type,
      c,
      r,
      w: s.w,
      h: s.h,
      hp: s.hp,
      enabled: true,
      timer: 0,
      target: null,
      here: 0, // crew at work in it right now
      eff: 0,
      status: '',
      salvo: 0,
      snag: 0,
      snagT: 0,
      aimX: 0,
      aimY: 0,
      fired: -9,
      stun: 0, // seconds left stopped by a pulse or an arc
      stunImm: 0, // seconds left shrugging off another
      stunLen: 0, // how long the last stun was: a stun must be longer to take hold
      burn: 0, // seconds left on fire
      shield: 0, // a shield projector's charge
      shDelay: 0, // seconds before it starts charging again after a hit
      shDown: 0, // seconds left broken
      soaked: 0, // what it has soaked so far
      charge: 0, // a battery bank's stored power
      mend: 0, // the room a drone bay is mending this step (0 for none): never saved
      mendWhy: '', // why a drone bay is idle: 'nothing' to mend, or 'alloy' short
      fa: 0, // a magazine's feed belt: the part of a round owed to the guns in reach
      feed: 0, // seconds left of "a magazine loaded a gun just now": never saved
      feedWhy: '', // why a working magazine is idle: 'none' in reach, 'full' guns, or 'empty' shelf
      shHit: -9,
      inv: {},
      built,
    };
    F.rooms.push(room);
    F.byId.set(room.id, room);
    for (let y = r; y < r + s.h; y++) for (let x = c; x < c + s.w; x++) F.roomAt[idx(x, y)] = room.id;
    F.rooms.sort((a, b) => PRI[a.type] - PRI[b.type] || a.id - b.id);
    touch(F);
    return room;
  }
  function removeRoom(F, room) {
    for (let y = room.r; y < room.r + room.h; y++) for (let x = room.c; x < room.c + room.w; x++) F.roomAt[idx(x, y)] = 0;
    F.rooms.splice(F.rooms.indexOf(room), 1);
    F.byId.delete(room.id);
    for (const cr of F.crew) if (cr.post === room.id) cr.post = 0;
    touch(F);
  }
  function invTotal(room) {
    let n = 0;
    for (const k in room.inv) n += room.inv[k];
    return n;
  }

  // ================================================================ structure
  /** Is cell i part of the Command Core? It is a hardened block: it holds the roof, is never an unheld ceiling and is never crushed. */
  const isCoreCell = (F, i) => !!F.coreId && F.roomAt[i] === F.coreId;
  /** Is (c, r) something a ceiling can rest on? Rock, the land, or a beam that stands on rock. */
  function pillarAt(F, c, r, extra) {
    if (!inGrid(c, r)) return c < 0 ? r >= SKY : false;
    const i = idx(c, r);
    if (isRockK(F.kind[i]) && !(extra && extra.dug === i)) return true;
    if (isCoreCell(F, i)) return true;
    if (F.fix[i] === BEAM && F.ground[i]) return true;
    return !!(extra && extra.beams && extra.beams.has(i));
  }
  /** An open cell with rock right above it: part of a ceiling that needs holding up. */
  function underRock(F, c, r, extra) {
    const i = idx(c, r);
    const open = F.kind[i] === OPEN || (extra && extra.dug === i);
    if (!open || r === 0) return false;
    const a = idx(c, r - 1);
    return isRockK(F.kind[a]) && !(extra && extra.dug === a);
  }
  /** Mark the unheld cells of row r into out (1 = unheld). Returns how many. */
  function rowWeak(F, r, out, extra) {
    const left = rowWeak.left || (rowWeak.left = new Int16Array(GW));
    let d = pillarAt(F, -1, r, extra) ? 0 : 999;
    for (let c = 0; c < GW; c++) {
      d = pillarAt(F, c, r, extra) ? 0 : d + 1;
      left[c] = d;
    }
    let n = 0;
    d = 999;
    for (let c = GW - 1; c >= 0; c--) {
      d = pillarAt(F, c, r, extra) ? 0 : d + 1;
      const i = idx(c, r);
      let weak = 0;
      if (underRock(F, c, r, extra) && !isCoreCell(F, i)) {
        const reach = SPAN + (F.reinf[idx(c, r - 1)] > 0 ? REINF_SPAN : 0);
        if (Math.min(d, left[c]) > reach) weak = 1;
      }
      if (out) out[i] = weak;
      n += weak;
    }
    return n;
  }
  function structure(F) {
    if (!F.structDirty) return;
    F.structDirty = false;
    for (let r = GH - 1; r >= 0; r--) {
      for (let c = 0; c < GW; c++) {
        const i = idx(c, r);
        F.ground[i] = F.fix[i] === BEAM && (rockAt(F, c, r + 1) || roomOn(F, c, r + 1) > 0 || (inGrid(c, r + 1) && F.ground[idx(c, r + 1)])) ? 1 : 0;
      }
    }
    for (let r = 0; r < GH; r++) rowWeak(F, r, F.weak);
  }
  /** Planned beams; with `ready`, only those whose alloy is already on site. */
  function plannedBeams(F, ready) {
    const s = new Set();
    for (const p of F.plans) if (p.type === 'beam' && (!ready || !p.have || (p.have.alloy || 0) >= FIX.beam.cost.alloy)) s.add(idx(p.c, p.r));
    return s;
  }
  /** Would digging out cell i leave more of its row unheld than now? Beams count once built, or once their alloy is on site. */
  function digSafe(F, i, beams) {
    const r = rowOf(i);
    beams = beams || plannedBeams(F, true);
    const before = rowWeak(F, r, null, { beams });
    const after = rowWeak(F, r, null, { beams, dug: i });
    return after <= before;
  }

  // ================================================================ walking
  /** Can crew stand on top of (c, r)? */
  function floorAt(F, c, r) {
    const k = kAt(F, c, r);
    if (isRockK(k)) return true;
    if (!inGrid(c, r)) return false;
    const i = idx(c, r);
    return F.roomAt[i] > 0 || F.fix[i] === LADDER;
  }
  function isNode(F, c, r) {
    const i = idx(c, r);
    const k = F.kind[i];
    if (isRockK(k)) return false;
    const rid = F.roomAt[i];
    if (rid) {
      const room = F.byId.get(rid);
      if (ROOMS[room.type].mount === 'clad') return false; // armour is no floor
      return r === room.r + room.h - 1; // a room's floor
    }
    if (F.fix[i] === LADDER || F.rope[i]) return true;
    if (k === VOID) return false;
    return floorAt(F, c, r + 1);
  }
  function walkGraph(F) {
    if (!F.walkDirty) return;
    F.walkDirty = false;
    F.walkVer++;
    for (let r = 0; r < GH; r++) for (let c = 0; c < GW; c++) F.node[idx(c, r)] = isNode(F, c, r) ? 1 : 0;
    F.fields.clear();
  }
  function climbable(F, a, b) {
    return F.fix[a] === LADDER || F.fix[b] === LADDER || F.rope[a] > 0 || F.rope[b] > 0;
  }
  /** Distances in steps from cell `from` to every cell crew can reach. Cached until the map changes. */
  function field(F, from) {
    walkGraph(F);
    let f = F.fields.get(from);
    if (f) return f;
    if (F.fields.size > 96) F.fields.clear();
    const dist = new Int16Array(N).fill(-1);
    const par = new Int32Array(N).fill(-1);
    const q = new Int32Array(N);
    let qh = 0;
    let qt = 0;
    if (from >= 0 && F.node[from]) {
      dist[from] = 0;
      q[qt++] = from;
    }
    const node = F.node;
    while (qh < qt) {
      const i = q[qh++];
      const c = i % GW;
      const d = dist[i] + 1;
      if (c > 0 && node[i - 1] && dist[i - 1] < 0) {
        dist[i - 1] = d;
        par[i - 1] = i;
        q[qt++] = i - 1;
      }
      if (c < GW - 1 && node[i + 1] && dist[i + 1] < 0) {
        dist[i + 1] = d;
        par[i + 1] = i;
        q[qt++] = i + 1;
      }
      const u = i - GW;
      if (u >= 0 && node[u] && dist[u] < 0 && climbable(F, i, u)) {
        dist[u] = d;
        par[u] = i;
        q[qt++] = u;
      }
      const dn = i + GW;
      if (dn < N && node[dn] && dist[dn] < 0 && climbable(F, i, dn)) {
        dist[dn] = d;
        par[dn] = i;
        q[qt++] = dn;
      }
    }
    f = { dist, par };
    F.fields.set(from, f);
    return f;
  }
  function pathTo(F, from, to) {
    const f = field(F, from);
    if (f.dist[to] < 0) return null;
    const path = [];
    for (let i = to; i !== from; i = f.par[i]) path.push(i);
    return path.reverse();
  }
  /** Cells to stand in while working on cell i: itself if it is walkable, else its neighbours. */
  function standsFor(F, i) {
    walkGraph(F);
    const c = colOf(i);
    const r = rowOf(i);
    const out = [];
    if (F.node[i]) out.push(i);
    if (c > 0 && F.node[i - 1]) out.push(i - 1);
    if (c < GW - 1 && F.node[i + 1]) out.push(i + 1);
    if (r > 0 && F.node[i - GW]) out.push(i - GW);
    if (r < GH - 1 && F.node[i + GW]) out.push(i + GW);
    // Overhead: a digger reaches one open cell above their head, which is what a room three cells tall needs in a two-high hall.
    if (r < GH - 2 && F.node[i + 2 * GW] && !isRockK(F.kind[i + GW]) && !F.roomAt[i + GW]) out.push(i + 2 * GW);
    return out;
  }
  /** Floor cells of a room, where its crew stand. */
  function roomStands(F, room) {
    walkGraph(F);
    const out = [];
    const r = room.r + room.h - 1;
    for (let x = room.c; x < room.c + room.w; x++) if (F.node[idx(x, r)]) out.push(idx(x, r));
    if (!out.length && ROOMS[room.type].mount === 'clad') return reachFor(F, idx(room.c, room.r));
    return out;
  }
  function nearest(f, cells) {
    let best = -1;
    let bd = Infinity;
    for (const i of cells) {
      const d = f.dist[i];
      if (d >= 0 && d < bd) {
        bd = d;
        best = i;
      }
    }
    return best < 0 ? null : { cell: best, d: bd };
  }

  /** Cells just outside a footprint, with which side they are on. */
  function around(c, r, w, h) {
    const out = [];
    for (let x = c; x < c + w; x++) {
      out.push([x, r - 1, 'top']);
      out.push([x, r + h, 'bottom']);
    }
    for (let y = r; y < r + h; y++) {
      out.push([c - 1, y, 'in']);
      out.push([c + w, y, 'out']);
    }
    return out;
  }

  // ================================================================ placing rooms and fixtures
  /** Can a room of this type go here, as things stand? { ok, why }. Paying is the haulers' job. */
  function checkPlace(F, type, c, r, opts = {}) {
    const s = ROOMS[type];
    if (!s || type === 'core') return { ok: false, why: 'Can’t build that' };
    if (!unlocked(F, type)) return { ok: false, why: needsText(type) };
    if (c < 0 || r < 0 || c + s.w > GW || r + s.h > GH) return { ok: false, why: 'Off the edge of the hold' };
    let airCells = 0;
    for (let y = r; y < r + s.h; y++) {
      for (let x = c; x < c + s.w; x++) {
        const i = idx(x, y);
        if (F.roomAt[i]) return { ok: false, why: 'Something is already there' };
        if (F.planAt[i] && F.planAt[i] !== opts.plan) return { ok: false, why: 'Already planned there' };
        if (F.fix[i] === LADDER) return { ok: false, why: 'Take the ladder out first' };
        const k = F.kind[i];
        if (isRockK(k) && !opts.dig) return { ok: false, why: 'Dig the rock out first' };
        if (s.mount === 'inside') {
          if (k === VOID) return { ok: false, why: 'Needs solid ground, not the chasm' };
          if (s.deep && y < SKY) return { ok: false, why: 'Must go underground' };
          if (k === AIR) airCells++;
        }
      }
    }
    if (s.mount === 'inside') {
      for (let x = c; x < c + s.w; x++) {
        if (!(rockAt(F, x, r + s.h) || roomOn(F, x, r + s.h))) return { ok: false, why: 'Needs a floor of rock under it' };
      }
    }
    const ring = around(c, r, s.w, s.h);
    if (s.mount === 'face' && !ring.some(([x, y, side]) => side === 'out' && isAir(F, x, y))) return { ok: false, why: 'Needs open air on the chasm side' };
    if (hangs(type) && !held(F, { id: 0, type, c, r, w: s.w, h: s.h })) return { ok: false, why: 'Must be fixed to rock or a room' };
    if (s.mount === 'clad' || s.mount === 'inside') {
      // Don't wall in a gun, condenser or grapple that needs to see the chasm.
      for (const [x, y, side] of ring) {
        if (side !== 'in') continue;
        const other = F.byId.get(roomOn(F, x, y));
        if (other && ROOMS[other.type].mount === 'face' && other.c + other.w === c && exposedCount(F, other) <= countRowsBlocked(other, r, s.h)) return { ok: false, why: `That would block the ${ROOMS[other.type].name.toLowerCase()}` };
      }
    }
    if (s.mount === 'inside' && airCells && r + s.h - 1 >= SKY) return { ok: false, why: 'Needs solid ground underneath' };
    return { ok: true, why: '' };
  }
  /** Guns, arms and armour are bolted to the cliff: they stand only while something holds them. */
  const hangs = (type) => ROOMS[type].mount === 'face' || ROOMS[type].mount === 'clad';
  /**
   * Is a gun, arm or plate still held? By rock or a dug-in room touching it, by the floor of a tunnel that ends at it, or by
   * another gun or plate that is itself held.
   */
  function held(F, room, seen = new Set()) {
    if (!hangs(room.type)) return true;
    seen.add(room.id);
    for (const [x, y, side] of around(room.c, room.r, room.w, room.h)) {
      if (rockAt(F, x, y)) return true;
      const o = F.byId.get(roomOn(F, x, y));
      if (o) {
        if (!seen.has(o.id) && held(F, o, seen)) return true;
      } else if ((side === 'in' || side === 'out') && kAt(F, x, y) === OPEN && rockAt(F, x, y + 1)) return true;
    }
    return false;
  }
  /** How many blocks of rock touch a gun, arm or plate: the fewer, the sooner a barrage drops it. */
  function footing(F, room) {
    let n = 0;
    for (const [x, y] of around(room.c, room.r, room.w, room.h)) if (rockAt(F, x, y)) n++;
    return n;
  }
  /** What a hit took away may have been all that held a gun: whatever stood before it and hangs on nothing now goes down the chasm. */
  function dropLoose(M, F, change) {
    const stood = F.rooms.filter((room) => hangs(room.type) && held(F, room));
    change();
    for (const room of stood) if (F.byId.get(room.id) === room && !held(F, room)) destroyRoom(M, F, room, 'fell');
  }
  /** Has the rock in front of a dug-in room been shot away, so it stands open to the drop? */
  function breached(F, room) {
    for (let y = room.r; y < room.r + room.h; y++) {
      for (let x = room.c + room.w; x < room.c + room.w + 3; x++) {
        if (isAir(F, x, y)) return x > room.c + room.w || kAt(F, x, y) === VOID;
        if (kAt(F, x, y) !== OPEN || roomOn(F, x, y)) break;
      }
    }
    return false;
  }
  function exposedCount(F, room) {
    let n = 0;
    for (let y = room.r; y < room.r + room.h; y++) if (isAir(F, room.c + room.w, y)) n++;
    return n;
  }
  function countRowsBlocked(room, r, h) {
    let n = 0;
    for (let y = room.r; y < room.r + room.h; y++) if (y >= r && y < r + h) n++;
    return n;
  }
  /** A face room works only while it can see the chasm. */
  function canSee(F, room) {
    return exposedCount(F, room) > 0;
  }
  /** Can a ladder, beam or reinforcement go in cell (c, r)? */
  function checkFix(F, type, c, r, opts = {}) {
    const s = FIX[type];
    if (!s) return { ok: false, why: 'Can’t build that' };
    if (!inGrid(c, r)) return { ok: false, why: 'Off the edge of the hold' };
    const i = idx(c, r);
    const k = F.kind[i];
    // A beam sits behind a room, so a room's plan doesn't block it; ladders and rooms still need their own cell.
    if (type === 'beam') {
      if (F.beamAt[i] && F.beamAt[i] !== opts.plan) return { ok: false, why: 'Already planned there' };
      const q = F.planAt[i] && F.planAt[i] !== opts.plan ? planById(F, F.planAt[i]) : null;
      if (q && q.type === 'ladder') return { ok: false, why: 'A ladder is planned there' };
    } else if ((F.planAt[i] && F.planAt[i] !== opts.plan) || (F.beamAt[i] && F.beamAt[i] !== opts.plan)) return { ok: false, why: 'Already planned there' };
    if (type === 'reinforce') {
      if (k !== STONE) return { ok: false, why: 'Reinforcement bolts onto solid rock' };
      if (F.reinf[i] > 0) return { ok: false, why: 'Already reinforced' };
      return { ok: true, why: '' };
    }
    if (F.roomAt[i] && type !== 'beam') return { ok: false, why: 'A room is in the way' };
    if (F.fix[i]) return { ok: false, why: F.fix[i] === LADDER ? 'There is a ladder there' : 'There is a beam there' };
    if (k === VOID) return { ok: false, why: 'Nothing to fix it to over the chasm' };
    if (isRockK(k) && !opts.dig) return { ok: false, why: 'Dig the rock out first' };
    if (type === 'beam') {
      if (r < SKY) return { ok: false, why: 'Beams prop up rock ceilings: put them underground' };
      const below = idx(c, r + 1);
      const ok = rockAt(F, c, r + 1) || roomOn(F, c, r + 1) > 0 || (inGrid(c, r + 1) && (F.fix[below] === BEAM || (opts.beams && opts.beams.has(below))));
      if (!ok) return { ok: false, why: 'A beam must stand on rock, a room or another beam' };
    }
    return { ok: true, why: '' };
  }
  function footprint(type, c, r) {
    const s = specOf(type);
    const w = s.w || 1;
    const h = s.h || 1;
    const out = [];
    for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) if (inGrid(x, y)) out.push(idx(x, y));
    return out;
  }

  // ================================================================ blueprints
  /**
   * Can this go here once its own cells are dug out? { ok, why, cells }: cells is the rock to dig.
   * Nothing is built at once: crew dig, carry the materials over and put it up.
   */
  function checkPlan(F, type, c, r) {
    const fix = isFix(type);
    const s = specOf(type);
    if (!s) return { ok: false, why: 'Can’t build that', cells: null };
    if (!unlocked(F, type)) return { ok: false, why: needsText(type), cells: null };
    const cells = [];
    if (type !== 'reinforce') for (const i of footprint(type, c, r)) if (isRockK(F.kind[i])) cells.push(i);
    const chk = fix ? checkFix(F, type, c, r, { dig: true, beams: plannedBeams(F) }) : checkPlace(F, type, c, r, { dig: true });
    if (!chk.ok) return { ok: false, why: chk.why, cells: null };
    if (!fix && cells.length) {
      // Pretend the rock is gone and look again: a face room must still see the chasm, and so on.
      const was = cells.map((i) => F.kind[i]);
      for (const i of cells) F.kind[i] = OPEN;
      const again = checkPlace(F, type, c, r);
      cells.forEach((i, k) => (F.kind[i] = was[k]));
      if (!again.ok) return { ok: false, why: again.why, cells: null };
    }
    return { ok: true, why: '', cells };
  }
  /** Lay a blueprint. { ok, why, plan } */
  function placePlan(M, F, type, c, r, opts = {}) {
    const chk = checkPlan(F, type, c, r);
    if (!chk.ok) return chk;
    const plan = { id: F.nextPlan++, type, c, r, cells: chk.cells, have: {}, inc: {}, prog: 0, rebuild: !!opts.rebuild, status: chk.cells.length ? 'digging' : 'supplies', at: M ? M.time : 0, bridge: !!opts.bridge };
    if (opts.first) F.plans.unshift(plan);
    else F.plans.push(plan);
    const layer = type === 'beam' ? F.beamAt : F.planAt;
    for (const i of footprint(type, c, r)) layer[i] = plan.id;
    for (const i of plan.cells) setMark(F, colOf(i), rowOf(i), true);
    F.taskT = 0;
    return { ok: true, why: '', plan };
  }
  function planById(F, id) {
    return F.plans.find((p) => p.id === id) || null;
  }
  function dropPlan(F, plan) {
    const k = F.plans.indexOf(plan);
    if (k < 0) return false;
    F.plans.splice(k, 1);
    const layer = plan.type === 'beam' ? F.beamAt : F.planAt;
    for (const i of footprint(plan.type, plan.c, plan.r)) if (layer[i] === plan.id) layer[i] = 0;
    for (const i of plan.cells) if (F.mark[i] && !F.plans.some((p) => p.cells.includes(i))) setMark(F, colOf(i), rowOf(i), false);
    F.claims.delete(`b${plan.id}`);
    return true;
  }
  /** Move a blueprint to the front of the queue (it is supplied and built next) or to the back. */
  function movePlan(F, plan, front) {
    const k = F.plans.indexOf(plan);
    if (k < 0) return false;
    F.plans.splice(k, 1);
    if (front) F.plans.unshift(plan);
    else F.plans.push(plan);
    F.taskT = 0;
    return true;
  }
  /** Where a room blueprint stands among the player's: { ahead, of }, counting only room blueprints still to be supplied or built. */
  function planQueue(F, plan) {
    let ahead = 0;
    let of = 0;
    for (const p of F.plans) {
      if (isFix(p.type)) continue;
      of++;
      if (p === plan) ahead = of - 1;
    }
    return { ahead, of };
  }
  /** Cancel a blueprint. Whatever was carried to it goes back to the core's stores. */
  function cancelPlan(F, plan) {
    const core = F.byId.get(F.coreId);
    if (core) for (const k in plan.have) core.inv[k] = (core.inv[k] || 0) + plan.have[k];
    return dropPlan(F, plan);
  }
  function planReady(F, p) {
    return isFix(p.type) ? checkFix(F, p.type, p.c, p.r, { plan: p.id }) : checkPlace(F, p.type, p.c, p.r, { plan: p.id });
  }
  function planNeeds(p) {
    const cost = specOf(p.type).cost;
    const out = {};
    for (const k in cost) {
      const left = cost[k] - (p.have[k] || 0);
      if (left > 0) out[k] = left;
    }
    return out;
  }
  function completePlan(M, F, p) {
    dropPlan(F, p);
    const i = idx(p.c, p.r);
    if (p.type === 'ladder') setFix(F, i, LADDER);
    else if (p.type === 'beam') setFix(F, i, BEAM);
    else if (p.type === 'reinforce') {
      F.reinf[i] = reinfMax(F);
      touch(F);
    } else {
      const room = addRoom(F, p.type, p.c, p.r, 1);
      F.stats.built++;
      M.events.push({ t: 'built', side: F.side, id: room.id, type: room.type });
      return room;
    }
    M.events.push({ t: 'fixed', side: F.side, type: p.type, c: p.c, r: p.r });
    return null;
  }
  /** Take a room down. Half its cost goes back to the core's stores, with what was inside it. */
  function demolish(M, F, room) {
    if (!room || room.type === 'core') return false;
    const core = F.byId.get(F.coreId);
    if (core) {
      for (const k in ROOMS[room.type].cost) core.inv[k] = (core.inv[k] || 0) + Math.floor(ROOMS[room.type].cost[k] / 2);
      for (const k in room.inv) core.inv[k] = (core.inv[k] || 0) + Math.floor(room.inv[k]);
    }
    removeRoom(F, room);
    return true;
  }
  /** The structure piece in cell i: 'ladder', 'beam', 'reinforce' or ''. */
  function fixType(F, i) {
    if (F.fix[i] === LADDER) return 'ladder';
    if (F.fix[i] === BEAM) return 'beam';
    return F.reinf[i] > 0 ? 'reinforce' : '';
  }
  /** Is a crew member standing on the ladder in cell i? Pulling it out would drop them. */
  function crewOnLadder(F, i) {
    return F.fix[i] === LADDER && F.crew.some((cr) => cr.at === i);
  }
  /** How many open cells would lose their ceiling if the beam or reinforcement in cell i came out (0 for a ladder). */
  function fixHolds(F, i) {
    const type = fixType(F, i);
    if (type !== 'beam' && type !== 'reinforce') return 0;
    const unheld = () => {
      F.structDirty = true;
      structure(F);
      let n = 0;
      for (let j = 0; j < N; j++) if (F.weak[j] && F.kind[j] === OPEN) n++;
      return n;
    };
    const before = unheld();
    const was = type === 'beam' ? F.fix[i] : F.reinf[i];
    if (type === 'beam') F.fix[i] = 0;
    else F.reinf[i] = 0;
    const after = unheld();
    if (type === 'beam') F.fix[i] = was;
    else F.reinf[i] = was;
    unheld(); // put the ground and the weak cells back as they were
    return Math.max(0, after - before);
  }
  /** Pull out a ladder or beam, or strip reinforcement. Half the alloy comes back. Not a ladder with someone on it. */
  function removeFix(M, F, i) {
    const core = F.byId.get(F.coreId);
    const type = fixType(F, i);
    if (!type || crewOnLadder(F, i)) return false;
    if (type === 'reinforce') F.reinf[i] = 0;
    else setFix(F, i, 0);
    touch(F);
    if (core) core.inv.alloy = (core.inv.alloy || 0) + Math.floor(FIX[type].cost.alloy / 2);
    return true;
  }

  // ================================================================ digging
  function setMark(F, c, r, on) {
    if (!inGrid(c, r)) return false;
    const i = idx(c, r);
    if (!isRockK(F.kind[i]) || F.roomAt[i]) return false;
    if (on && !F.mark[i]) {
      F.mark[i] = 1;
      F.taskT = 0;
      return true;
    }
    if (!on && F.mark[i]) {
      F.mark[i] = 0;
      F.digP[i] = 0;
      F.claims.delete(`d${i}`);
      return true;
    }
    return false;
  }
  function breakRock(M, F, i, why) {
    const v = F.vein[i];
    F.kind[i] = OPEN;
    F.mark[i] = 0;
    F.digP[i] = 0;
    F.vein[i] = 0;
    F.rockHp[i] = 0;
    F.reinf[i] = 0;
    F.crack[i] = 0;
    touch(F);
    if (why === 'dig') F.stats.dug++;
    M.events.push({ t: why === 'dig' ? 'dug' : 'rock', side: F.side, c: colOf(i), r: rowOf(i), vein: v });
    return v;
  }

  // ================================================================ crew
  function addCrew(F, c, r) {
    const cr = { id: F.nextCrew++, at: idx(c, r), x: c + 0.5, y: r + 1, path: null, pi: 0, pver: -1, goal: -1, job: null, carry: null, water: 1, food: 1, rest: 1, hp: 100, post: 0, act: 'idle', think: 0.2 * (F.nextCrew % 5), face: 1, hold: 0 };
    F.crew.push(cr);
    return cr;
  }
  function crewDies(M, F, cr, why) {
    const k = F.crew.indexOf(cr);
    if (k < 0) return;
    endJob(F, cr);
    F.crew.splice(k, 1);
    F.stats.died++;
    M.events.push({ t: 'crewDied', side: F.side, x: cr.x, y: cr.y, why });
  }
  function hurtCrewAt(M, F, cells, dmg) {
    for (let k = F.crew.length - 1; k >= 0; k--) {
      const cr = F.crew[k];
      if (!cells.has(cr.at)) continue;
      cr.hp -= dmg;
      if (cr.hp <= 0) crewDies(M, F, cr, 'shot');
    }
  }

  // ================================================================ soldiers and raiders
  const workerCount = (F) => F.crew.reduce((n, cr) => n + (cr.sol ? 0 : 1), 0);
  const soldierCount = (F) => F.crew.reduce((n, cr) => n + (cr.sol ? 1 : 0), 0);
  /** Most soldiers the hold can field: workers never fall under DRAFT_MIN or half the crew. */
  function garrisonMax(F) {
    const total = F.crew.length;
    return Math.max(0, total - Math.max(DRAFT_MIN, Math.ceil(total / 2)));
  }
  function setGarrison(F, n) {
    F.garrison = Math.max(0, Math.min(99, Math.round(n) || 0));
  }
  /** The drill ground: the first built, switched-on room that drills. */
  function barracksFor(F) {
    for (const room of F.rooms) if (room.built && room.enabled && ROOMS[room.type].drill && room.stands && room.stands.length) return room;
    return null;
  }
  /** The first working Training Yard (built and powered: a crewless room switched off has no staff, so no power), or null. Recruits drill there, and finish as veterans. */
  function yardFor(F) {
    for (const room of F.rooms) if (room.built && room.eff > 0 && ROOMS[room.type].yard && room.stands && room.stands.length) return room;
    return null;
  }
  const freeIn = (room, k) => Math.max(0, (room.inv[k] || 0) - ((room.res && room.res[k]) || 0));
  /** Can the stores' unreserved stock (not the works' shelves, which spend() never touches) cover this? */
  function canSpend(F, cost) {
    for (const k in cost) {
      let have = 0;
      for (const room of F.rooms) if (room.built && ROOMS[room.type].store) have += freeIn(room, k);
      if (have < cost[k]) return false;
    }
    return true;
  }
  /** Take kit from the stores' unreserved stock, all of it or none. */
  function spend(F, cost) {
    const free = freeIn;
    if (!canSpend(F, cost)) return false;
    for (const k in cost) {
      let n = cost[k];
      for (const room of F.rooms) {
        if (n <= 0) break;
        if (!room.built || !ROOMS[room.type].store) continue;
        const take = Math.min(n, free(room, k));
        if (take <= 0) continue; // a store that never held any has no count to take from: undefined - 0 is NaN, and a NaN count poisons the room's capacity and every haul into it
        room.inv[k] -= take;
        n -= take;
      }
    }
    return true;
  }
  /** Raiders are digging in: not yet reachable, but the soldiers stand to where they will come out. */
  const digging = (F) => F.raid.find((rd) => rd.mode === 'dig');
  /** The nearest raider this walk field can reach, or null: raiders digging in off the walk graph are not one to chase. */
  function nearestRaider(F, f) {
    let best = null;
    for (const rd of F.raid) {
      const d = f.dist[rd.at];
      if (d < 0) continue;
      if (!best || d < best.d || (d === best.d && rd.id < best.rd.id)) best = { rd, d };
    }
    return best;
  }
  /** Beside or on the same cell (a ladder joins cells above and below). */
  function adjacent(a, b) {
    if (a === b) return true;
    const dc = Math.abs(colOf(a) - colOf(b));
    const dr = Math.abs(rowOf(a) - rowOf(b));
    return dc + dr === 1;
  }
  /** Start drilling one worker, if the garrison is short, the barracks is open and the stores can issue the kit. */
  function draft(M, F) {
    const room = barracksFor(F);
    if (!room) return;
    let have = 0;
    for (const cr of F.crew) if (cr.sol || (cr.job && cr.job.k === 'drill')) have++;
    if (have >= Math.min(F.garrison, garrisonMax(F))) return;
    if (!canSpend(F, KIT)) return; // the same count spend() uses: shells on a works' shelf are not issued
    const ground = yardFor(F) || room; // a working Training Yard first, else the barracks's own ground
    const st = ground.stands[0];
    const fl = field(F, st);
    let best = null;
    for (const cr of F.crew) {
      if (cr.sol || cr.carry || inWard(F, cr)) continue; // a patient is not drafted
      if (cr.job && cr.job.k !== 'op' && cr.job.k !== 'rest') continue; // not mid-build, mid-dig or mid-haul
      if (reeling(F, cr)) continue; // nor with a grapple's piece half reeled in
      const d = fl.dist[cr.at];
      if (d < 0) continue;
      if (!best || d < best.d || (d === best.d && cr.id < best.cr.id)) best = { cr, d };
    }
    if (!best) return;
    const cr = best.cr;
    if (cr.job) endJob(F, cr);
    cr.post = 0;
    startJob(F, cr, { k: 'drill', room: ground.id, t: 0 }, ground.stands[cr.id % ground.stands.length]);
  }
  function makeRaider(F, owner, at, hp) {
    return { id: F.nextRaid++, owner, at, x: colOf(at) + 0.5, y: rowOf(at) + 1, hp: hp || RAIDER_HP, mx: hp || RAIDER_HP, mode: 'walk', cool: 0.5, target: null, think: 0, path: null, pi: 0, pver: -1, goal: -1, face: -1, carry: null, water: 1, food: 1 };
  }
  /** Put a raider belonging to `owner` into hold F, on a cell crew can stand in. */
  function spawnRaider(M, F, owner, at) {
    walkGraph(F);
    if (!F.node[at]) return null;
    const rd = makeRaider(F, owner, at);
    F.raid.push(rd);
    M.events.push({ t: 'raiders', side: F.side, owner, x: rd.x, y: rd.y });
    return rd;
  }
  function killRaider(M, F, rd) {
    const k = F.raid.indexOf(rd);
    if (k < 0) return;
    F.raid.splice(k, 1);
    M.sides[rd.owner].stats.raidersLost = (M.sides[rd.owner].stats.raidersLost || 0) + 1;
    M.events.push({ t: 'raiderDied', side: F.side, owner: rd.owner, x: rd.x, y: rd.y });
  }
  /** Soldiers strike the raiders beside them, once a second, and wake to defend the hold. */
  function fights(M, F, dt) {
    for (const cr of F.crew) {
      if (!cr.sol) continue;
      cr.cool = Math.max(0, (cr.cool || 0) - dt);
      if (!F.raid.length) continue;
      const near = nearestRaider(F, field(F, cr.at));
      let foe = null;
      for (const rd of F.raid) if (adjacent(cr.at, rd.at) && (!foe || rd.hp < foe.hp || (rd.hp === foe.hp && rd.id < foe.id))) foe = rd;
      if (foe) {
        if (cr.job && (cr.job.k === 'chase' || cr.job.k === 'muster' || cr.job.k === 'rest')) endJob(F, cr);
        cr.act = 'fight';
        if (cr.cool <= 0) {
          cr.cool = BLOW_EVERY;
          cr.blow = M.time;
          foe.hp -= SOLDIER_HIT;
          if (foe.hp <= 0) killRaider(M, F, foe);
        }
      } else if (cr.job && ((near && (cr.job.k === 'rest' || cr.job.k === 'muster' || cr.job.k === 'chase')) || (digging(F) && cr.job.k === 'muster')) && (cr.rethink = (cr.rethink || 0) - dt) <= 0) {
        cr.rethink = 0.5;
        endJob(F, cr); // look again: the nearest raider has moved, or one has arrived
      }
    }
  }
  /** What a raider goes for: the nearest of our crew, else the most worthwhile room. */
  function raiderTarget(F, rd) {
    const f = field(F, rd.at);
    let best = null;
    for (const cr of F.crew) {
      const d = f.dist[cr.at];
      if (d < 0) continue;
      const sc = d - (cr.sol ? 4 : 0);
      if (!best || sc < best.sc || (sc === best.sc && cr.id < best.id)) best = { sc, k: 'crew', id: cr.id };
    }
    if (best && best.sc <= 14) return { k: best.k, id: best.id };
    let pick = null;
    for (const room of F.rooms) {
      if (!room.built || !room.stands || !room.stands.length || ROOMS[room.type].decoy) continue; // a raider inside the hold does not climb to a bait mast
      const st = nearest(f, room.stands);
      if (!st) continue;
      const sc = st.d * 0.5 - targetWeight(F, room, 4);
      if (!pick || sc < pick.sc || (sc === pick.sc && room.id < pick.id)) pick = { sc, id: room.id };
    }
    return pick ? { k: 'room', id: pick.id } : null;
  }
  function raiderFall(F, rd) {
    const c = colOf(rd.at);
    for (let r = rowOf(rd.at) + 1; r < GH; r++) {
      const i = idx(c, r);
      if (isRockK(F.kind[i])) break;
      if (F.node[i]) {
        rd.hp -= (r - rowOf(rd.at)) * 12;
        rd.at = i;
        rd.x = c + 0.5;
        rd.y = r + 1;
        rd.path = null;
        return;
      }
    }
    rd.hp = 0;
  }
  function raiders(M, F, dt) {
    if (!F.raid.length) {
      if (F.ropes) dropRopes(F, dt);
      return;
    }
    walkGraph(F);
    for (let k = F.raid.length - 1; k >= 0; k--) {
      const rd = F.raid[k];
      if (rd.hp <= 0) {
        killRaider(M, F, rd);
        continue;
      }
      if (rd.mode === 'dig') {
        raidDig(M, F, rd, dt);
        continue;
      }
      if (!F.node[rd.at]) {
        raiderFall(F, rd);
        if (rd.hp <= 0) {
          killRaider(M, F, rd);
          continue;
        }
      }
      rd.cool = Math.max(0, rd.cool - dt);
      rd.think -= dt;
      const tg = rd.target;
      const alive = tg && (tg.k === 'crew' ? F.crew.some((c) => c.id === tg.id) : F.byId.has(tg.id));
      if (!alive || rd.think <= 0) {
        rd.think = 0.6;
        rd.target = raiderTarget(F, rd);
      }
      if (!rd.target) continue;
      let goal = -1;
      let victim = null;
      if (rd.target.k === 'crew') {
        victim = F.crew.find((c) => c.id === rd.target.id);
        goal = victim ? victim.at : -1;
        if (victim && adjacent(rd.at, victim.at)) {
          if (rd.cool <= 0) {
            rd.cool = BLOW_EVERY;
            rd.blow = M.time;
            victim.hp -= RAIDER_HIT;
            if (victim.hp <= 0) crewDies(M, F, victim, 'raid');
          }
          continue;
        }
      } else {
        const room = F.byId.get(rd.target.id);
        if (!room || !room.stands) continue;
        if (room.stands.includes(rd.at)) {
          if (rd.cool <= 0) {
            rd.cool = BLOW_EVERY;
            rd.blow = M.time;
            damageCell(M, M.sides[rd.owner], F, colOf(rd.at), rowOf(rd.at), RAIDER_HIT, 1);
          }
          continue;
        }
        const st = nearest(field(F, rd.at), room.stands);
        goal = st ? st.cell : -1;
      }
      if (goal < 0) continue;
      if (rd.goal !== goal || rd.pver !== F.walkVer || !rd.path) {
        if (!setGoal(F, rd, goal)) {
          rd.target = null;
          continue;
        }
      }
      if (rd.path && rd.pi < rd.path.length) stepAlong(F, rd, dt);
    }
  }


  // ---------------------------------------------------------------- blimps, ropes and digging raiders
  function addRope(F, i) {
    if (F.rope[i]) return;
    F.rope[i] = 1;
    F.ropes++;
    touch(F);
  }
  /**
   * The raid is over: take every rope down at once, but only if everyone who can get home now still can after (someone
   * on a rope, or on the clifftop it leads to, would be stranded). Otherwise they stay and it is tried again in two seconds.
   */
  function dropRopes(F, dt) {
    F.ropeT = (F.ropeT || 0) - dt;
    if (F.ropeT > 0) return;
    F.ropeT = 2;
    walkGraph(F);
    const home0 = homeField(F);
    const safe = home0 ? F.crew.filter((cr) => home0.dist[cr.at] >= 0) : [];
    const was = [];
    for (let i = 0; i < N; i++) {
      if (F.rope[i]) {
        was.push(i);
        F.rope[i] = 0;
      }
    }
    const ver = F.ver;
    touch(F);
    walkGraph(F);
    const home1 = homeField(F);
    if (safe.some((cr) => !F.node[cr.at] || !home1 || home1.dist[cr.at] < 0)) {
      for (const i of was) F.rope[i] = 1;
      F.ver = ver; // nothing changed to look at: no need to redraw
      touch(F);
      F.ver = ver;
      return;
    }
    F.ropes = 0;
  }
  /** Drop a rope from open cell i down through open air to the cell above a floor (which needs none). A room's cells end it: whoever is on the rope falls in. */
  function ropeDown(F, i) {
    let j = i;
    for (let n = 0; n < 12 && j < N; n++) {
      if (F.kind[j] === VOID || isRockK(F.kind[j]) || F.roomAt[j] || floorAt(F, colOf(j), rowOf(j) + 1)) return;
      addRope(F, j);
      j += GW;
    }
  }
  /** How fast a raider digs at cell `i` of hold F: 1, or a mesh's slow when a built, switched-on mesh lies within its radius (the best one counts; they do not stack). Raiders' own digging only: shells, crew and shafts are not slowed. */
  function digMul(F, i) {
    let mul = 1;
    const c = colOf(i);
    const r = rowOf(i);
    for (const room of F.rooms) {
      const m = ROOMS[room.type].mesh;
      if (!m || !room.built || !room.enabled || m.slow >= mul) continue;
      const dx = Math.max(room.c - c, 0, c - (room.c + room.w - 1));
      const dy = Math.max(room.r - r, 0, r - (room.r + room.h - 1));
      if (Math.max(dx, dy) <= m.r) mul = m.slow;
    }
    return mul;
  }
  /**
   * A raider landed on the clifftop digs straight down, one strike a second, only ever at rock: ropes follow the
   * hole, and once the hole is joined to the hold (open air below, or a room's roof) they carry on as ordinary raiders.
   */
  function raidDig(M, F, rd, dt) {
    rd.cool = Math.max(0, rd.cool - dt);
    if (rd.path && rd.pi < rd.path.length) {
      stepAlong(F, rd, dt);
      return;
    }
    const below = rd.at + GW;
    if (below >= N) {
      rd.mode = 'walk';
      return;
    }
    const k = F.kind[below];
    if (isRockK(k)) {
      if (rd.cool > 0) return;
      rd.cool = BLOW_EVERY;
      rd.blow = M.time;
      damageCell(M, M.sides[rd.owner], F, colOf(below), rowOf(below), RAIDER_DIG * digMul(F, below), 1);
      if (!isRockK(F.kind[below])) addRope(F, below);
      return;
    }
    if (F.roomAt[below]) {
      // The hole opens onto a room's roof: down they go, onto its floor (and take the fall).
      rd.mode = 'walk';
      rd.path = null;
      raiderFall(F, rd);
      if (rd.hp <= 0) killRaider(M, F, rd);
      return;
    }
    if (!F.rope[below]) ropeDown(F, below);
    if (!F.rope[below] && !floorAt(F, colOf(below), rowOf(below) + 1)) {
      rd.mode = 'walk'; // the chasm or the like: nothing to rope, nothing to stand on
      return;
    }
    walkGraph(F);
    rd.path = [below];
    rd.pi = 0;
    // Joined to the hold? Then they are an ordinary raider from here.
    const home = homeField(F);
    if (home && home.dist[below] >= 0) rd.mode = 'walk';
  }
  /** Where a raid should land on this clifftop: the column with the least rock to dig that opens onto the hold, or null. */
  function raidSite(F) {
    walkGraph(F);
    const home = homeField(F);
    const core = F.byId.get(F.coreId);
    if (!home || !core) return null;
    let best = null;
    for (let c = 0; c < F.landEdge; c++) {
      const top = idx(c, SKY - 1);
      if (F.kind[top] !== AIR || F.roomAt[top] || !F.node[top]) continue;
      let cost = 0;
      let r = SKY;
      for (; r < GH; r++) {
        const i = idx(c, r);
        if (!isRockK(F.kind[i])) break;
        const dig = RAIDER_DIG * digMul(F, i);
        cost += (F.kind[i] === RUBBLE ? RUBBLE_HP : F.vein[i] ? VEIN_HP : ROCK_HP) / dig + (F.reinf[i] || 0) / Math.max(dig * 0.15, dig - reinfArmour(F));
      }
      if (r >= GH || F.kind[idx(c, r)] === VOID) continue;
      if (F.roomAt[idx(c, r)]) cost += 4; // they would drop onto a room's floor and take the fall: an open hall is kinder
      let joins = false;
      for (let rr = r; rr < Math.min(GH, r + 12); rr++) {
        const j = idx(c, rr);
        if (isRockK(F.kind[j])) break;
        if (home.dist[j] >= 0) {
          joins = true;
          break;
        }
      }
      if (!joins) continue;
      const score = cost + 0.01 * Math.abs(c - core.c);
      if (!best || score < best.score) best = { c, score, cost };
    }
    return best;
  }
  /** Where the soldiers should stand to meet a hole being dug at column c: the first cell they can reach below it. */
  function underDig(F, f, c) {
    for (let r = SKY; r < GH; r++) {
      const i = idx(c, r);
      if (!isRockK(F.kind[i]) && !F.rope[i] && f.dist[i] >= 0) return i;
    }
    return -1;
  }
  const worldX = (F, c) => (F.side === 0 ? c * C : WORLD_W - c * C);
  const blimpsOf = (M, side) => M.blimps.filter((b) => b.owner === side).length;
  /** Seconds until blimp b is over its column (0 once it is). */
  const blimpEta = (M, b) => (b.phase === 'fly' ? Math.abs(worldX(M.sides[1 - b.owner], b.col + 0.5) - b.x) / BLIMP.speed : 0);
  /** Soldiers at the barracks that could climb aboard: standing to or asleep near it, not out on a job or in a fight. */
  function boarders(F) {
    const room = barracksFor(F);
    if (!room) return [];
    const f = field(F, room.stands[0]);
    return F.crew.filter((cr) => cr.sol && f.dist[cr.at] >= 0 && f.dist[cr.at] <= 8 && (!cr.job || cr.job.k === 'muster' || (cr.job.k === 'rest' && !inWard(F, cr))));
  }
  /** Why side F cannot send `n` soldiers over the chasm now, or '' if it can. */
  function whyNoRaid(M, F, n) {
    if (M.over) return 'The match is over';
    if (!hasTech(F, BLIMP.tech)) return `Blimps need the ${TECH[BLIMP.tech].name} research`;
    if (M.ceasefire > 0) return 'Ceasefire: no raids yet';
    if (lullNear(M)) return 'The weather keeps the blimps down';
    if (!barracksFor(F)) return 'Needs a working Barracks';
    if (blimpsOf(M, F.side) >= BLIMP.max) return 'Both blimps are already out';
    if (!canSpend(F, BLIMP.cost)) return `A blimp costs ${BLIMP.cost.alloy} alloy in the stores`;
    if (boarders(F).length < Math.max(1, n || 1)) return 'No soldier is free at the Barracks';
    if (!raidSite(M.sides[1 - F.side])) return 'No way in to their hold from the top';
    return '';
  }
  /** Take n soldiers from the barracks and lift off. Returns the blimp, or null with `why` unsaid: ask whyNoRaid. */
  function launchBlimp(M, F, n) {
    n = Math.max(1, Math.min(BLIMP.cap, Math.round(n) || 1));
    if (whyNoRaid(M, F, n)) return null;
    const crew = boarders(F)
      .sort((a, b) => b.hp - a.hp || a.id - b.id)
      .slice(0, n);
    if (!spend(F, BLIMP.cost)) return null;
    const foe = M.sides[1 - F.side];
    const site = raidSite(foe);
    for (const cr of crew) {
      endJob(F, cr);
      F.crew.splice(F.crew.indexOf(cr), 1);
    }
    const b = {
      id: M.nextBlimp++,
      owner: F.side,
      x: worldX(F, F.landEdge - 2),
      y: BLIMP.y,
      hp: BLIMP.hp,
      phase: 'fly',
      t: 0,
      col: site.c,
      cargo: crew.map((cr) => r1(cr.hp)),
    };
    M.blimps.push(b);
    F.stats.raidsSent++;
    foe.stats.raided++;
    M.events.push({ t: 'blimpUp', side: F.side, id: b.id, n: crew.length, x: b.x, y: b.y });
    return b;
  }
  function blimpGone(M, b, why) {
    const k = M.blimps.indexOf(b);
    if (k >= 0) M.blimps.splice(k, 1);
    M.events.push({ t: why, side: b.owner, id: b.id, x: b.x, y: b.y, n: b.n || 0 });
  }
  /** Fly the blimps: over to their column, rope the raiders down one at a time, then away. */
  function blimps(M, dt) {
    for (let k = M.blimps.length - 1; k >= 0; k--) {
      const b = M.blimps[k];
      const foe = M.sides[1 - b.owner];
      const home = M.sides[b.owner];
      const tx = worldX(foe, b.col + 0.5);
      b.t += dt;
      if (b.phase === 'fly') {
        const d = tx - b.x;
        const step = BLIMP.speed * dt;
        if (Math.abs(d) <= step) {
          b.x = tx;
          b.phase = 'hang';
          b.t = 0;
          b.unloadT = 0;
        } else b.x += Math.sign(d) * step;
      } else if (b.phase === 'hang') {
        b.unloadT -= dt;
        if (b.cargo.length && b.unloadT <= 0 && b.t >= BLIMP.hang * 0.5) {
          b.unloadT = BLIMP.unload;
          const hp = b.cargo.shift();
          const rd = makeRaider(foe, b.owner, idx(b.col, SKY - 1), hp);
          rd.mode = 'dig';
          rd.col = b.col;
          foe.raid.push(rd);
          M.events.push({ t: 'raiders', side: foe.side, owner: b.owner, x: rd.x, y: rd.y, dig: 1 });
        }
        if (!b.cargo.length && b.t >= BLIMP.hang) {
          b.phase = 'leave';
          b.t = 0;
        }
      } else {
        const back = worldX(home, home.landEdge - 2);
        b.x += Math.sign(back - b.x) * BLIMP.speed * dt;
        if (b.t >= BLIMP.leave) {
          if (b.cargo.length) blimpBack(M, home, b);
          blimpGone(M, b, 'blimpHome');
        }
      }
    }
  }
  /** A blimp turned back by the weather lands its soldiers at home again, at the Barracks (or the core). */
  function blimpBack(M, F, b) {
    const room = barracksFor(F) || F.byId.get(F.coreId);
    const at = room.stands && room.stands.length ? room.stands[0] : roomStands(F, room)[0];
    for (const hp of b.cargo) {
      const cr = addCrew(F, colOf(at), rowOf(at));
      cr.sol = 1;
      cr.hp = hp;
    }
    b.n = b.cargo.length;
    b.cargo = [];
  }
  /** Flak found a blimp: it takes a hit, and when it gives out everyone aboard goes down with it. */
  function blimpHit(M, F, b, dmg) {
    b.hp -= dmg || BLIMP.hit;
    if (b.hp > 0) return;
    M.sides[b.owner].stats.raidersLost += b.cargo.length;
    if (b.cargo.length) F.stats.blimpsDown++; // one that already unloaded and was shot on the way out does not count
    b.n = b.cargo.length;
    blimpGone(M, b, 'blimpDown');
  }

  // ================================================================ what needs doing
  /** Can a hauler take item k out of this room? Stores give anything; works give what they make. */
  function offered(room, k) {
    const s = ROOMS[room.type];
    if (s.store || room.type === 'grapple') return true;
    return !!(s.out && s.out[k] != null);
  }
  /** Room left for item k, less what's already on its way unless `arriving` (a hauler at the door). */
  function roomCap(room, k, arriving) {
    const s = ROOMS[room.type];
    const inc = arriving || !room.inc ? 0 : room.inc[k] || 0;
    if (s.store) return s.store - invTotal(room) - (arriving || !room.inc ? 0 : sumOf(room.inc));
    if (s.feed && s.feed.cap[k] != null) return s.feed.cap[k] - (room.inv[k] || 0); // only ever asked on arrival: a magazine is no store, and its own request nets off what is on the way
    if (s.mag && s.mag[k] != null) return s.mag[k] - (room.inv[k] || 0) - inc;
    if (s.in && s.in[k] != null) return inBuf(s, k) * 1.3 - (room.inv[k] || 0) - inc;
    if (s.research && k === 'crystal') return 8 - (room.inv[k] || 0) - inc;
    return 0;
  }
  function sumOf(o) {
    let n = 0;
    if (o) for (const k in o) n += o[k];
    return n;
  }
  const manhattan = (a, b) => Math.abs(colOf(a) - colOf(b)) + Math.abs(rowOf(a) - rowOf(b)) * 1.5;
  function planStands(F, p) {
    walkGraph(F);
    // Only spots the crew can get to from home: the roof of a room is a floor nobody can climb onto.
    const home = homeField(F);
    const out = new Set();
    const add = (j) => {
      if (!home || home.dist[j] >= 0) out.add(j);
    };
    for (const i of footprint(p.type, p.c, p.r)) {
      if (p.type !== 'reinforce' && F.node[i]) add(i);
      for (const j of standsFor(F, i)) add(j);
    }
    if (!out.size) {
      // Reach up to two cells, from anywhere the crew can get to.
      for (const i of footprint(p.type, p.c, p.r)) {
        const c = colOf(i);
        const r = rowOf(i);
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            if (Math.abs(dr) + Math.abs(dc) > 2 || !inGrid(c + dc, r + dr)) continue;
            const j = idx(c + dc, r + dr);
            if (F.node[j]) add(j);
          }
        }
      }
    }
    return [...out];
  }
  /** Walking distances from the core, or null with no core. */
  /**
   * Where the hold is walked from: the core's pocket of the walkways, unless more of the crew are in another one (a shell broke
   * the way out of the core's). Then it is the pocket with the most crew, so the rest of the hold can still be built, supplied and
   * mended, and the core is the room that is cut off (the AI, and the panel's ladder button, bridge back to it). A tie goes to
   * the core's pocket, then to the pocket of the crew member listed first. The pick is kept until the map or the crew count changes.
   */
  function homeField(F) {
    const core = F.byId.get(F.coreId);
    if (!core) return null;
    const st = roomStands(F, core);
    const f = st.length ? field(F, st[0]) : null;
    if (!F.crew.length) return f;
    const key = `${F.walkVer}:${F.crew.length}`;
    if (!F.homeAlt || F.homeAlt.key !== key) {
      const at = f ? F.crew.filter((cr) => f.dist[cr.at] >= 0).length : 0;
      let from = -1;
      if (at * 2 <= F.crew.length) {
        let most = at;
        const seen = new Set();
        for (const cr of F.crew) {
          if (seen.has(cr) || !F.node[cr.at] || (f && f.dist[cr.at] >= 0)) continue;
          const g = field(F, cr.at);
          let n = 0;
          for (const o of F.crew) {
            if (g.dist[o.at] >= 0) {
              seen.add(o);
              n++;
            }
          }
          if (n > most) (most = n), (from = cr.at);
        }
      }
      F.homeAlt = { key, from };
    }
    return F.homeAlt.from >= 0 ? field(F, F.homeAlt.from) : f;
  }
  const BRIDGE_MAX = 6;
  /**
   * The fewest ladders that would let crew walk from the core to a cut-off room again, as cells, or null when it takes
   * more than BRIDGE_MAX or cannot be done. A ladder already planned costs nothing, and is left out unless `planned` is set:
   * then the planned ones on the way are in the list too. A shell that breaks the floor of a walkway leaves a cell nobody
   * can stand in: a ladder in it, or in the cell under it, joins it up.
   */
  function bridgeCells(F, room, planned = false) {
    const home = homeField(F);
    if (!home) return null;
    const goal = new Set(roomStands(F, room));
    if (!goal.size) return null;
    walkGraph(F);
    const ladderPlanned = (j) => {
      const pl = F.planAt[j] && planById(F, F.planAt[j]);
      return !!pl && pl.type === 'ladder';
    };
    // Can a ladder go in cell j? 0 if one is there or planned, 1 if one can be laid, -1 if not.
    const ladder = (j) => {
      if (j < 0 || j >= N) return -1;
      if (F.fix[j] === LADDER || ladderPlanned(j)) return 0;
      const k = F.kind[j];
      if (isRockK(k) || k === VOID || F.roomAt[j] || F.fix[j] || F.planAt[j] || F.beamAt[j]) return -1;
      return 1;
    };
    // Open air or a hall a crew member could stand in with a floor under it (a beam may stand in it).
    const standable = (j) => {
      const k = F.kind[j];
      return !isRockK(k) && k !== VOID && !F.roomAt[j];
    };
    const cost = new Int16Array(N).fill(-1);
    const par = new Int32Array(N).fill(-1);
    const lay = new Int32Array(N).fill(-1); // where the step into this cell lays its ladder: this cell, the one under it, or none
    const buckets = [[]];
    for (let i = 0; i < N; i++) if (home.dist[i] >= 0) (cost[i] = 0), buckets[0].push(i);
    for (let b = 0; b <= BRIDGE_MAX; b++) {
      const q = buckets[b] || [];
      for (let h = 0; h < q.length; h++) {
        const i = q[h];
        if (cost[i] !== b) continue;
        if (goal.has(i)) {
          const out = [];
          for (let j = i; j >= 0 && cost[j] >= 0 && par[j] >= 0; j = par[j]) {
            const at = lay[j];
            if (at < 0) continue;
            if (ladder(at) === 1 || (planned && ladderPlanned(at))) out.push(at);
          }
          return [...new Set(out.reverse())];
        }
        const c = i % GW;
        const hasLadder = F.fix[i] === LADDER || F.rope[i] > 0 || lay[i] === i || ladderPlanned(i);
        const tries = [];
        for (const j of [c > 0 ? i - 1 : -1, c < GW - 1 ? i + 1 : -1]) {
          if (j < 0) continue;
          if (F.node[j]) tries.push([j, 0, -1]);
          else if (standable(j)) {
            const here = ladder(j);
            const under = j + GW < N ? ladder(j + GW) : -1;
            if (here >= 0) tries.push([j, here, j]);
            else if (under >= 0) tries.push([j, under, j + GW]);
          }
        }
        for (const j of [i - GW, i + GW]) {
          if (j < 0 || j >= N || !standable(j)) continue;
          const there = F.fix[j] === LADDER || F.rope[j] > 0 || ladderPlanned(j);
          if (F.node[j] && (hasLadder || there)) tries.push([j, 0, -1]);
          else {
            const add = ladder(j); // a ladder laid in j makes the climb, whatever stands in i
            if (add >= 0) tries.push([j, add, j]);
          }
        }
        for (const [j, add, at] of tries) {
          const nc = b + add;
          if (nc > BRIDGE_MAX || (cost[j] >= 0 && cost[j] <= nc)) continue;
          cost[j] = nc;
          par[j] = i;
          lay[j] = at;
          (buckets[nc] = buckets[nc] || []).push(j);
        }
      }
    }
    return null;
  }
  /** Builders and menders can reach up to two cells, when nothing is right beside the work. */
  function reachFor(F, i) {
    const near = standsFor(F, i);
    if (near.length) return near;
    const out = [];
    const c = colOf(i);
    const r = rowOf(i);
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        if (Math.abs(dr) + Math.abs(dc) > 2 || !inGrid(c + dc, r + dr)) continue;
        if (F.node[idx(c + dc, r + dr)]) out.push(idx(c + dc, r + dr));
      }
    }
    return out;
  }
  const roomPlanned = (F, i) => {
    const p = F.planAt[i] ? planById(F, F.planAt[i]) : null;
    return !!p && !isFix(p.type);
  };
  /** A beam planned on top of a beam that isn't up yet, or a room on a room, waits for it. */
  function waitsOn(F, p) {
    const s = specOf(p.type);
    const below = p.r + (s.h || 1);
    for (let x = p.c; x < p.c + (s.w || 1); x++) {
      if (!inGrid(x, below)) continue;
      const q = (p.type === 'beam' ? F.beamAt : F.planAt)[idx(x, below)];
      const o = q && q !== p.id ? planById(F, q) : null;
      if (o && (isFix(p.type) ? p.type === 'beam' && o.type === 'beam' : !isFix(o.type))) return true;
    }
    return false;
  }
  /** Is a planned beam propping up a ceiling that is already cracking? */
  function beamUrgent(F, p) {
    const r = p.r;
    for (let dc = -3; dc <= 3; dc++) {
      const c = p.c + dc;
      if (inGrid(c, r) && F.weak[idx(c, r)]) return true;
    }
    return false;
  }
  const POST_PRI = { geo: 0, condenser: 1, farm: 2, flak: 2.4, heavyflak: 2.4, pointdef: 2.4, shieldproj: 2.4, autocannon: 2.5, twincannon: 2.5, mortar: 2.5, incendiary: 2.5, emp: 2.5, arc: 2.5, howitzer: 2.5, missile: 2.5, cluster: 2.5, breaker: 2.5, buster: 2.5, lance: 2.5, railgun: 2.5, mine: 3, foundry: 3.5, smelter: 3.5, refinery: 3.7, assembly: 3.9, lab: 4, institute: 4, shellworks: 4.5, armoury: 4.5, grapple: 5, mess: 5.5, missilefab: 6 };

  function buildTasks(M, F) {
    walkGraph(F);
    structure(F);
    const add = (o, k, n) => (o[k] = (o[k] || 0) + n);
    for (const room of F.rooms) {
      room.res = {};
      room.inc = {};
      room.sleepers = 0;
    }
    for (const p of F.plans) p.inc = {};
    for (const cr of F.crew) {
      const j = cr.job;
      if (!j) continue;
      if (j.k === 'haul') {
        if (j.phase === 'get') {
          const s = F.byId.get(j.src);
          if (s) add(s.res, j.item, j.n);
        }
        const d = j.room ? F.byId.get(j.room) : null;
        if (d) add(d.inc, j.item, j.n);
        const p = j.plan ? planById(F, j.plan) : null;
        if (p) add(p.inc, j.item, j.n);
      } else if (j.k === 'repair' && j.phase === 'get') {
        const s = F.byId.get(j.src);
        if (s) add(s.res, 'alloy', j.n);
      } else if (j.k === 'eat' || j.k === 'drink') {
        const s = F.byId.get(j.room);
        if (s) add(s.res, j.item, 1);
      } else if (j.k === 'rest' && j.room) {
        const s = F.byId.get(j.room);
        if (s) s.sleepers++;
      }
    }
    // Totals in stores and on the works' shelves, for the panel and the AI.
    const totals = {};
    const held = {};
    for (const k of RES) totals[k] = held[k] = 0;
    for (const room of F.rooms) {
      if (!room.built) continue;
      for (const k in room.inv) if (offered(room, k)) totals[k] += room.inv[k];
      if (ROOMS[room.type].store) for (const k in room.inv) held[k] += room.inv[k] + ((room.inc && room.inc[k]) || 0);
    }
    F.totals = totals;
    F.held = held;
    // Digging
    const beams = plannedBeams(F, true);
    if (!F.unsafe) F.unsafe = new Uint8Array(N);
    F.unsafe.fill(0);
    const planCell = new Map();
    F.plans.forEach((p, k) => {
      for (const i of p.cells) planCell.set(i, k);
    });
    const digs = [];
    for (let i = 0; i < N; i++) {
      if (!F.mark[i]) continue;
      if (!isRockK(F.kind[i])) {
        F.mark[i] = 0;
        continue;
      }
      const stands = standsFor(F, i);
      if (!stands.length) continue;
      if (!digSafe(F, i, beams)) {
        F.unsafe[i] = 1;
        continue;
      }
      const pk = planCell.get(i);
      digs.push({ cell: i, stands, prio: pk != null ? 530 - Math.min(40, pk) : 480 });
    }
    // Blueprints: dig, supply, build.
    const builds = [];
    const requests = [];
    // The player's blueprints take what is in store in the order they were laid, so a cheap one laid later does not
    // jump the queue by soaking up the alloy as it comes in. Ladders, beams and reinforcement come first, out of turn.
    // A blueprint still being dug claims nothing yet. The AI plans one or two rooms at a time and keeps the old way.
    let pool = null;
    if (!F.ai) {
      pool = {};
      for (const it of RES) pool[it] = totals[it] || 0;
      for (const p of F.plans) {
        if (!isFix(p.type)) continue;
        const need = planNeeds(p);
        for (const it in need) pool[it] -= Math.max(0, need[it] - (p.inc[it] || 0));
      }
    }
    for (let k = 0; k < F.plans.length; k++) {
      const p = F.plans[k];
      let left = 0;
      for (const i of p.cells) {
        if (!isRockK(F.kind[i])) continue;
        left++;
        if (!F.mark[i]) setMark(F, colOf(i), rowOf(i), true);
      }
      if (left) {
        p.status = p.cells.some((i) => F.unsafe[i]) ? 'unsafe' : 'digging';
        // Beams and ladders take their alloy while the rock is still being dug: a beam with its
        // alloy on site counts as a prop, which is what makes digging its own cell safe.
        if (p.type === 'beam' || p.type === 'ladder') {
          const need = planNeeds(p);
          const at = idx(p.c, p.r);
          const base = p.type === 'beam' ? (beamUrgent(F, p) ? 900 : 700) : p.bridge ? 900 : 660; // a bridge to a cut-off room comes before mending the core
          for (const it in need) {
            const want = need[it] - (p.inc[it] || 0);
            if (want >= 0.5) requests.push({ plan: p.id, item: it, need: Math.ceil(want), prio: base - 30, at });
          }
        }
        continue;
      }
      const waiting = waitsOn(F, p);
      if (!waiting) {
        const chk = planReady(F, p);
        if (!chk.ok) {
          cancelPlan(F, p);
          k--;
          M.events.push({ t: 'planFailed', side: F.side, type: p.type, why: chk.why });
          continue;
        }
      }
      if (!planStands(F, p).length) {
        p.status = 'unreachable';
        if (p.unreach == null) p.unreach = M.time; // since when: the AI gives up on a prop nobody can reach
        continue;
      }
      p.unreach = null;
      const urgent = (p.type === 'beam' && beamUrgent(F, p)) || !!p.bridge;
      const base = urgent ? 900 : p.type === 'beam' ? 700 : p.type === 'ladder' ? 660 : p.rebuild ? 640 : 600 - Math.min(60, k * 2);
      const need = planNeeds(p);
      let missing = false;
      let queued = false;
      const at = idx(p.c, p.r);
      for (const it in need) {
        missing = true;
        let want = need[it] - (p.inc[it] || 0);
        if (pool && !isFix(p.type) && want > 0) {
          const free = Math.max(0, Math.floor(pool[it] + 1e-6)); // whole units: a fraction rounded up would take from the one in front
          if (want > free && free < Math.floor((totals[it] || 0) + 1e-6)) queued = true; // short, and an earlier blueprint has a claim on what there is
          pool[it] -= want;
          want = Math.min(want, free);
        }
        if (want >= 0.5) requests.push({ plan: p.id, item: it, need: Math.ceil(want), prio: base - 30, at });
      }
      p.status = missing ? (queued ? 'queued' : 'supplies') : waiting ? 'waiting' : 'building';
      if (!missing && !waiting) builds.push({ plan: p, stands: planStands(F, p), prio: base });
    }
    // Rooms: feed them, empty them, mend them.
    const sources = [];
    const clears = [];
    const repairs = [];
    const stores = [];
    const water = [];
    const food = [];
    const beds = [];
    const wards = [];
    const mags = F.rooms.filter((r) => r.built && r.eff > 0 && ROOMS[r.type].feed); // magazines that are working
    // Cut off: no crew member can walk from the core to anywhere it is worked from, most often because a shell broke the floor
    // of the walkway out to it. Its stock is stranded, and the panel and the AI must not count on it.
    const home = homeField(F);
    const stranded = {};
    for (const k of RES) stranded[k] = 0;
    for (const room of F.rooms) {
      if (!room.built) continue;
      const s = ROOMS[room.type];
      room.stands = roomStands(F, room);
      const was = !!room.cut;
      room.cut = !!home && !room.stands.some((c) => home.dist[c] >= 0); // the core too, when the crew are all outside its pocket
      if (room.cut) {
        for (const k in room.inv) if (offered(room, k)) stranded[k] += room.inv[k];
        if (!was && (s.crew || s.store)) M.events.push({ t: 'cutOff', side: F.side, id: room.id, type: room.type });
      }
      if (!room.stands.length) continue;
      const at = room.stands[0];
      if (s.store) stores.push(room);
      if (s.beds) beds.push(room);
      if (s.ward && room.eff > 0) wards.push(room); // a working sickbay only: eff is 0 when it is switched off, stopped or unpowered
      sources.push(room);
      if (room.enabled) {
        if (s.in) {
          for (const it in s.in) {
            const buf = inBuf(s, it);
            const have = (room.inv[it] || 0) + (room.inc[it] || 0);
            if (have < buf * 0.6) requests.push({ room: room.id, item: it, need: Math.ceil(buf - have), prio: have < 1 ? 470 : 450, at });
          }
        }
        if (s.research && researchNeedsCrystal(F)) {
          const want = 5 - (room.inv.crystal || 0) - (room.inc.crystal || 0);
          if (want >= 1) requests.push({ room: room.id, item: 'crystal', need: Math.ceil(want), prio: 440, at });
        }
        if (s.mag) {
          for (const it in s.mag) {
            const want = s.mag[it] - (room.inv[it] || 0) - (room.inc[it] || 0);
            const left = (room.inv[it] || 0) + (room.inc[it] || 0);
            if (want >= s.ammo[it] && (want >= s.mag[it] / 2 || left < s.ammo[it] * 2) && !fedBy(mags, room, it)) requests.push({ room: room.id, item: it, need: Math.ceil(want), prio: M.ceasefire < 90 ? 700 : 430, at, load: 1 });
          }
        }
        if (s.feed) {
          for (const it in s.feed.cap) {
            const want = s.feed.cap[it] - (room.inv[it] || 0) - (room.inc[it] || 0);
            if (want >= Math.min(CARRY, s.feed.cap[it] * 0.25)) requests.push({ room: room.id, item: it, need: Math.ceil(want), prio: 400, at });
          }
        }
      }
      if (!s.store) {
        for (const it in room.inv) {
          if (!offered(room, it)) continue;
          const avail = room.inv[it] - (room.res[it] || 0);
          if (avail >= Math.min(6, (s.buf || BUF) * 0.5) && !stockFull(F, it)) clears.push({ room, item: it });
        }
      }
      // The core first, then the rooms that make things (a hold that stops making alloy, water or power cannot pay for anything else), then the guns.
      if (room.hp < s.hp * 0.85) repairs.push({ key: `r${room.id}`, room: room.id, what: 'room', stands: room.stands, prio: room.type === 'core' ? 660 : s.out || s.gen ? 540 : s.cat === 'weapons' ? 520 : 420, missing: s.hp - room.hp });
      if ((room.inv.water || 0) >= 1 && (s.store || (s.out && s.out.water))) water.push(room);
      if ((room.inv.food || 0) >= 1 && (s.store || (s.out && s.out.food))) food.push(room);
    }
    const rmax = reinfMax(F);
    for (let i = 0; i < N; i++) {
      if (F.fix[i]) {
        const max = F.fix[i] === LADDER ? FIX.ladder.hp : FIX.beam.hp;
        if (F.fixHp[i] < max * 0.7) repairs.push({ key: `c${i}`, cell: i, what: 'fix', stands: reachFor(F, i), prio: F.fix[i] === BEAM ? 580 : 380, missing: max - F.fixHp[i] });
      } else if (F.reinf[i] > 0 && F.reinf[i] < rmax * 0.7) {
        repairs.push({ key: `c${i}`, cell: i, what: 'reinf', stands: reachFor(F, i), prio: 400, missing: rmax - F.reinf[i] });
      }
    }
    F.tasks = { digs, builds, requests, sources, clears, repairs, stores, water, food, beds, wards };
    F.stranded = stranded;
  }

  /** Hand out room posts: the most important rooms get crew first, and some hands stay free. */
  function posts(M, F) {
    const n = workerCount(F);
    // Enough free hands for the carrying and building waiting to be done.
    // Only work someone could start now counts: an order for alloy with none in store does not.
    const T = F.tasks;
    const tot = F.totals || {};
    let backlog = 0;
    if (T) {
      for (const t of T.requests) if (t.need >= 1 && (tot[t.item] || 0) >= 1) backlog++;
      backlog += T.clears.length + T.builds.length + Math.min(10, T.digs.length) * 0.6;
    }
    const hands = n >= 4 ? Math.max(2, Math.min(Math.round(n * 0.45), Math.round(n * 0.2 + backlog * 0.5))) : 1;
    let room4 = n - hands;
    const want = [];
    for (const room of F.rooms) {
      const s = ROOMS[room.type];
      if (!room.built || !room.enabled || !s.crew) continue;
      if (s.cat === 'weapons' || s.intercept) {
        if (quietLeft(M) > 45) continue; // the opening, or a lull with time in it: the gun crews go to other work
      }
      if (s.research && !F.project && !nextTech(F)) continue; // nothing left to research
      if (room.type === 'grapple' && !canSee(F, room)) continue;
      want.push(room);
    }
    // Water and food come first only while they are short; a full larder lets the works have the hands.
    const t = F.totals || {};
    const need = (k) => ((t[k] || 0) < 25 ? -1 : (t[k] || 0) < 70 ? 1.5 : 6.5);
    const pri = (room) => {
      const o = ROOMS[room.type].out;
      return o && o.water ? need('water') : o && o.food ? need('food') : POST_PRI[room.type] ?? 9;
    };
    // Power rooms (geotherm taps, plants, reactors) get hands only as the hold needs their power. One nobody can walk to is no help.
    const geos = want.filter((r) => ROOMS[r.type].gen && (!r.cut || r.staff > 0)).sort((a, b) => genOf(b) - genOf(a));
    const rest = want.filter((r) => !ROOMS[r.type].gen).sort((a, b) => pri(a) - pri(b) || a.id - b.id);
    const core = F.byId.get(F.coreId);
    let supply = core ? ROOMS.core.gen : 0;
    // Rooms that run without crew (bunkhouses, sentries, magazines) draw power whoever is posted where.
    let demand = 0;
    for (const room of F.rooms) if (room.built && room.enabled && !ROOMS[room.type].crew) demand += ROOMS[room.type].power || 0;
    let most = 0; // made by the strongest generator with hands
    const open = new Map();
    // A generator takes all the hands it needs (a plant two, a reactor three), not just one: half a crew is half the power.
    const powerUp = (need, spare) => {
      while (supply < need && geos.length && room4 >= ROOMS[geos[0].type].crew + spare) {
        const g = geos.shift();
        const k = ROOMS[g.type].crew;
        open.set(g.id, k);
        room4 -= k;
        supply += genOf(g);
        most = Math.max(most, genOf(g));
      }
    };
    for (const room of rest) {
      if (room4 <= 0) break;
      const s = ROOMS[room.type];
      if (s.power) powerUp(demand + s.power, 1);
      const k = Math.min(s.crew, room4);
      open.set(room.id, k);
      room4 -= k;
      demand += s.power;
    }
    powerUp(demand, 0); // the last hands, or a hold where only crewless rooms draw power
    if (most) powerUp(demand + most, 0); // with hands to spare, one more than needed: a meal or a sleep no longer dims the hold
    // What the panel says of a room with nobody in it: 'short' of hands, or 'rest' when it is not needed now.
    for (const room of F.rooms) room.postless = !ROOMS[room.type].crew || open.has(room.id) ? '' : rest.includes(room) || (geos.includes(room) && supply < demand) ? 'short' : 'rest';
    // Keep posts that still stand; release the rest.
    const filled = new Map();
    for (const cr of F.crew) {
      if (!cr.post) continue;
      if (cr.sol) {
        cr.post = 0;
        continue;
      }
      const k = open.get(cr.post) || 0;
      const f = filled.get(cr.post) || 0;
      if (f < k || reeling(F, cr)) filled.set(cr.post, f + 1);
      else {
        cr.post = 0;
        if (cr.job && cr.job.k === 'op') endJob(F, cr);
      }
    }
    for (const [rid, k] of open) {
      let f = filled.get(rid) || 0;
      if (f >= k) continue;
      const room = F.byId.get(rid);
      const stands = room.stands || roomStands(F, room);
      if (!stands.length) continue;
      const fl = field(F, stands[0]);
      while (f < k) {
        let best = null;
        for (const cr of F.crew) {
          if (cr.post || cr.sol || (cr.job && (cr.job.k === 'drill' || cr.job.k === 'rest')) || inWard(F, cr)) continue; // a sleeper would hold the post and leave it empty
          const busy = cr.job && cr.job.k !== 'eat' && cr.job.k !== 'drink';
          const d = fl.dist[cr.at];
          if (d < 0) continue;
          const score = d + (busy ? 40 : 0);
          if (!best || score < best.score) best = { cr, score };
        }
        if (!best) break;
        best.cr.post = rid;
        f++;
      }
    }
  }

  // ================================================================ crew at work
  function startJob(F, cr, job, goal) {
    cr.job = job;
    if (job.key) F.claims.set(job.key, cr.id);
    cr.act = 'walk';
    if (!setGoal(F, cr, goal)) {
      endJob(F, cr);
      return false;
    }
    return true;
  }
  function setGoal(F, cr, goal) {
    cr.goal = goal;
    cr.path = pathTo(F, cr.at, goal);
    cr.pi = 0;
    cr.pver = F.walkVer;
    return !!cr.path;
  }
  function endJob(F, cr) {
    const j = cr.job;
    if (j && j.key && F.claims.get(j.key) === cr.id) F.claims.delete(j.key);
    cr.job = null;
    cr.path = null;
    cr.act = 'idle';
    cr.think = Math.min(cr.think, 0.1);
  }
  const TRIP = 8; // a trip's picking up and putting down, in cells of walking
  function bestSource(F, f, item, not, load = 0, at = -1) {
    let best = null;
    for (const room of F.tasks.sources) {
      if (room.id === not || !offered(room, item)) continue;
      let avail = Math.floor((room.inv[item] || 0) - (room.res[item] || 0));
      if (item === 'shells' && F.shellFloor > 0 && ROOMS[room.type].store) avail -= F.shellFloor; // the guns do not eat the soldiers' kits
      if (avail < 1) continue;
      const st = nearest(f, room.stands);
      if (!st) continue;
      if (load) {
        // A gun's refill: the least walking per shell carried, so a full load from the store beats one off the works' shelf.
        const cost = (st.d + manhattan(st.cell, at) + TRIP) / Math.min(CARRY, load, avail);
        if (!best || cost < best.cost) best = { room, cell: st.cell, d: st.d, avail, cost };
        continue;
      }
      // Draw from the works' shelves before the stores, so the works keep running.
      const d = st.d + (ROOMS[room.type].store ? 4 : 0);
      if (!best || d < best.d) best = { room, cell: st.cell, d, avail };
    }
    return best;
  }
  function bestStore(F, from, item, n) {
    let best = null;
    for (const room of F.tasks.stores) {
      if (roomCap(room, item) < 1) continue;
      const d = manhattan(from, room.stands[0]);
      if (!best || d < best.d) best = { room, d };
    }
    return best;
  }
  /** Take what's in hand somewhere useful: a room or blueprint asking for it, or a store. */
  function deliver(M, F, cr, f) {
    const k = cr.carry.k;
    if ((k === 'water' && cr.water < 0.6) || (k === 'food' && cr.food < 0.6)) {
      cr[k === 'water' ? 'water' : 'food'] = 1;
      F.ate[k] = (F.ate[k] || 0) + 1;
      cr.carry.n -= 1;
      if (cr.carry.n <= 0) {
        cr.carry = null;
        return;
      }
    }
    let best = null;
    for (const t of F.tasks.requests) {
      if (t.item !== k || t.need < 1) continue;
      const dest = t.plan ? planById(F, t.plan) : F.byId.get(t.room);
      if (!dest) continue;
      const stands = t.plan ? planStands(F, dest) : dest.stands;
      const st = nearest(f, stands);
      if (!st) continue;
      const score = t.prio - st.d * 2;
      if (!best || score > best.score) best = { score, t, cell: st.cell };
    }
    if (best) {
      const n = Math.min(cr.carry.n, best.t.need);
      best.t.need -= n;
      startJob(F, cr, { k: 'haul', item: k, n, src: 0, room: best.t.room || 0, plan: best.t.plan || 0, phase: 'put' }, best.cell);
      return;
    }
    let store = null;
    for (const room of F.tasks.stores) {
      if (roomCap(room, k) < 1) continue;
      const st = nearest(f, room.stands);
      if (st && (!store || st.d < store.d)) store = { room, cell: st.cell, d: st.d };
    }
    if (store) {
      startJob(F, cr, { k: 'haul', item: k, n: cr.carry.n, src: 0, room: store.room.id, plan: 0, phase: 'put' }, store.cell);
      return;
    }
    cr.hold += 0.5;
    if (cr.hold > 60) {
      cr.carry = null; // nowhere to put it: drop it in the chasm of forgotten things
      cr.hold = 0;
    }
  }
  /** Is there any of it this crew member could walk to? */
  function canGet(F, item, at) {
    const f = field(F, at);
    for (const room of F.tasks[item]) if ((room.inv[item] || 0) - (room.res[item] || 0) >= 1 && nearest(f, room.stands)) return true;
    return false;
  }
  function seek(F, cr, f, item) {
    if (cr.carry && cr.carry.k === item) {
      cr[item] = 1;
      F.ate[item] = (F.ate[item] || 0) + 1;
      cr.carry.n -= 1;
      if (cr.carry.n <= 0) cr.carry = null;
      return true;
    }
    let best = null;
    for (const room of F.tasks[item]) {
      if ((room.inv[item] || 0) - (room.res[item] || 0) < 1) continue;
      const st = nearest(f, room.stands);
      if (st && (!best || st.d < best.d)) best = { room, cell: st.cell, d: st.d };
    }
    if (!best) return false;
    best.room.res[item] = (best.room.res[item] || 0) + 1;
    return startJob(F, cr, { k: item === 'water' ? 'drink' : 'eat', room: best.room.id, item }, best.cell);
  }
  /** Hurt enough for a cot, with a working sickbay about and no raider in the hold. Whether a cot is free is for seekWard to find. */
  const wantsWard = (F, cr) => F.tasks.wards.length > 0 && !F.raid.length && cr.hp < maxHp(cr) * WARD_BELOW;
  /** On the way to a sickbay's cot, or in it: not to be handed a post until they are well. */
  function inWard(F, cr) {
    const j = cr.job;
    if (!j || j.k !== 'rest' || !j.room) return false;
    const room = F.byId.get(j.room);
    return !!room && !!ROOMS[room.type].ward;
  }
  /** The nearest working sickbay with a free cot that a hand standing where `f` starts can walk to, as { room, cell, d }, or null. `sleepers` doubles as the patient count: a sickbay has no bunks, so sleep() never sees it. */
  function freeCot(F, f) {
    let best = null;
    for (const room of F.tasks.wards) {
      if (room.sleepers >= ROOMS[room.type].ward.beds) continue;
      const st = nearest(f, room.stands);
      if (st && (!best || st.d < best.d)) best = { room, cell: st.cell, d: st.d };
    }
    return best;
  }
  function seekWard(F, cr, f) {
    const best = freeCot(F, f);
    if (!best) return false;
    best.room.sleepers++;
    return startJob(F, cr, { k: 'rest', room: best.room.id }, best.cell);
  }
  function sleep(F, cr, f) {
    let best = null;
    for (const room of F.tasks.beds) {
      if (room.sleepers >= ROOMS[room.type].beds) continue;
      const st = nearest(f, room.stands);
      if (st && (!best || st.d < best.d)) best = { room, cell: st.cell, d: st.d };
    }
    if (best) {
      best.room.sleepers++;
      return startJob(F, cr, { k: 'rest', room: best.room.id }, best.cell);
    }
    if (cr.rest > 0.08) return false;
    return startJob(F, cr, { k: 'rest', room: 0 }, cr.at); // drops where they stand
  }

  /** Alloy repairs may take (the core's aside): what the stores hold, less what is already promised to builds and other menders, less REPAIR_KEEP. */
  function repairFree(F) {
    let promised = 0;
    for (const room of F.rooms) promised += (room.res && room.res.alloy) || 0;
    return Math.floor((F.totals.alloy || 0) - promised - REPAIR_KEEP);
  }
  function assign(M, F, cr) {
    if (!F.tasks) return;
    walkGraph(F);
    if (!F.node[cr.at]) return;
    const f = field(F, cr.at);
    if (cr.carry) {
      deliver(M, F, cr, f);
      if (cr.job) return;
    }
    if (cr.sol && (nearestRaider(F, f) || (digging(F) && cr.water >= 0.35 && cr.food >= 0.35 && cr.rest >= 0.25))) {
      assignSoldier(F, cr, f); // a raider they can reach comes before a meal, one digging in only if they are fed and rested
      return;
    }
    if (cr.water < 0.35 && seek(F, cr, f, 'water')) return;
    if (cr.food < 0.35 && seek(F, cr, f, 'food')) return;
    if (cr.rest < 0.25 && sleep(F, cr, f)) {
      cr.post = 0; // someone else can mind the room while they sleep
      return;
    }
    if (wantsWard(F, cr) && seekWard(F, cr, f)) {
      cr.post = 0; // hurt: someone else can mind the room while they mend
      return;
    }
    if (cr.sol) {
      assignSoldier(F, cr, f);
      return;
    }
    if (cr.post) {
      const room = F.byId.get(cr.post);
      if (room && room.enabled && room.built && room.stands) {
        // Spread a room's crew over its floor.
        let mates = 0;
        for (const o of F.crew) if (o !== cr && o.post === room.id) mates++;
        const st = room.stands.length > 1 ? room.stands[mates % room.stands.length] : room.stands[0];
        if (st != null && f.dist[st] >= 0) {
          startJob(F, cr, { k: 'op', room: room.id }, st);
          return;
        }
      }
      cr.post = 0;
    }
    if (cr.carry) return;
    const T = F.tasks;
    let best = null;
    const take = (score, job, goal, after) => {
      if (!best || score > best.score) best = { score, job, goal, after };
    };
    for (const t of T.digs) {
      if (F.claims.has(`d${t.cell}`)) continue;
      const st = nearest(f, t.stands);
      if (st) take(t.prio - st.d * 3, { k: 'dig', cell: t.cell, key: `d${t.cell}` }, st.cell);
    }
    for (const t of T.builds) {
      const key = `b${t.plan.id}`;
      if (F.claims.has(key)) continue;
      const st = nearest(f, t.stands);
      if (st) take(t.prio - st.d * 3, { k: 'build', plan: t.plan.id, key }, st.cell);
    }
    for (const t of T.requests) {
      if (t.need < 1) continue;
      const src = bestSource(F, f, t.item, t.room, t.load ? t.need : 0, t.at);
      if (!src) continue;
      const dest = t.plan ? planById(F, t.plan) : F.byId.get(t.room);
      const dst = !dest ? [] : t.plan ? planStands(F, dest) : dest.stands || [];
      if (!nearest(field(F, src.cell), dst)) continue;
      const n = Math.min(CARRY, t.need, src.avail);
      take(t.prio - (src.d + manhattan(src.cell, t.at)) * 2, { k: 'haul', item: t.item, n, src: src.room.id, room: t.room || 0, plan: t.plan || 0, phase: 'get' }, src.cell, () => {
        t.need -= n;
        src.room.res[t.item] = (src.room.res[t.item] || 0) + n;
      });
    }
    if (T.repairs.length && lullOn(M)) {
      // While the weather holds the guns, repairs cost nothing: the crew walk straight to the damage and mend it bare-handed.
      for (const t of T.repairs) {
        if (F.claims.has(t.key)) continue;
        const st = nearest(f, t.stands);
        if (!st) continue;
        take(t.prio - st.d * 2, { k: 'repair', key: t.key, what: t.what, room: t.room || 0, cell: t.cell != null ? t.cell : -1, src: 0, n: 0, phase: 'fix', free: 1 }, st.cell);
      }
    } else if (T.repairs.length) {
      const src = bestSource(F, f, 'alloy', 0);
      if (src) {
        const free = repairFree(F);
        for (const t of T.repairs) {
          if (F.claims.has(t.key)) continue;
          const core = t.what === 'room' && t.room === F.coreId;
          if (!core && free < 1) continue;
          const st = nearest(field(F, src.cell), t.stands);
          if (!st) continue;
          const n = Math.max(1, Math.min(CARRY, src.avail, Math.ceil(t.missing * REPAIR_COST), core ? CARRY : free));
          take(t.prio - (src.d + st.d) * 2, { k: 'repair', key: t.key, what: t.what, room: t.room || 0, cell: t.cell != null ? t.cell : -1, src: src.room.id, n, phase: 'get' }, src.cell, () => {
            src.room.res.alloy = (src.room.res.alloy || 0) + n;
          });
        }
      }
    }
    for (const t of T.clears) {
      const avail = Math.floor((t.room.inv[t.item] || 0) - (t.room.res[t.item] || 0));
      if (avail < 1) continue;
      const st = nearest(f, t.room.stands);
      if (!st) continue;
      const sink = bestStore(F, st.cell, t.item, avail);
      if (!sink) continue;
      const n = Math.min(CARRY, avail);
      take(300 - (st.d + sink.d) * 1.5, { k: 'haul', item: t.item, n, src: t.room.id, room: sink.room.id, plan: 0, phase: 'get' }, st.cell, () => {
        t.room.res[t.item] = (t.room.res[t.item] || 0) + n;
      });
    }
    if (!best) return;
    if (startJob(F, cr, best.job, best.goal) && best.after) best.after();
  }

  /** A soldier chases the nearest raider, or musters at the drill ground. */
  function assignSoldier(F, cr, f) {
    const best = nearestRaider(F, f);
    if (best) {
      if (best.d > 1) startJob(F, cr, { k: 'chase' }, best.rd.at);
      return;
    }
    const dig = digging(F);
    if (dig) {
      const at = underDig(F, f, dig.col);
      if (at >= 0) {
        if (at !== cr.at) startJob(F, cr, { k: 'muster' }, at);
        return;
      }
    }
    const room = barracksFor(F);
    if (!room) return;
    const st = room.stands[cr.id % room.stands.length];
    if (st !== cr.at && f.dist[st] >= 0) startJob(F, cr, { k: 'muster' }, st);
  }

  /** Walk along the path. True once there. */
  function stepAlong(F, cr, dt) {
    while (cr.pi < cr.path.length && dt > 0) {
      const next = cr.path[cr.pi];
      const tx = colOf(next) + 0.5;
      const ty = rowOf(next) + 1;
      const climb = colOf(next) === colOf(cr.at) && next !== cr.at;
      let sp = (climb ? CLIMB : WALK) * (cr.carry ? 0.85 : 1) * (cr.water <= 0 || cr.food <= 0 ? 0.6 : 1);
      const dx = tx - cr.x;
      const dy = ty - cr.y;
      const d = Math.hypot(dx, dy);
      if (dx) cr.face = dx > 0 ? 1 : -1;
      if (d <= sp * dt) {
        cr.x = tx;
        cr.y = ty;
        cr.at = next;
        cr.pi++;
        dt -= d / sp;
      } else {
        cr.x += (dx / d) * sp * dt;
        cr.y += (dy / d) * sp * dt;
        dt = 0;
      }
    }
    return cr.pi >= cr.path.length;
  }
  /** The floor gave way under them: drop to the next thing to stand on. */
  function fall(M, F, cr) {
    const c = colOf(cr.at);
    for (let r = rowOf(cr.at) + 1; r < GH; r++) {
      const i = idx(c, r);
      if (isRockK(F.kind[i])) break;
      if (F.node[i]) {
        const rows = r - rowOf(cr.at);
        cr.at = i;
        cr.x = c + 0.5;
        cr.y = r + 1;
        cr.hp -= rows > 1 ? rows * 12 : 0;
        endJob(F, cr);
        if (cr.hp <= 0) crewDies(M, F, cr, 'fell');
        return;
      }
    }
    crewDies(M, F, cr, F.kind[cr.at] === RUBBLE ? 'buried' : 'fell');
  }

  function runCrew(M, F, dt) {
    walkGraph(F);
    for (let k = F.crew.length - 1; k >= 0; k--) {
      const cr = F.crew[k];
      const resting = cr.job && cr.job.k === 'rest' && cr.act === 'work';
      cr.water = Math.max(0, cr.water - THIRST * dt);
      cr.food = Math.max(0, cr.food - HUNGER * dt);
      if (!resting) cr.rest = Math.max(0, cr.rest - TIRE * dt * (cr.act === 'work' ? 1.3 : 0.8));
      if (cr.water <= 0 || cr.food <= 0) {
        cr.hp -= STARVE_HP * dt;
        if (cr.hp <= 0) {
          crewDies(M, F, cr, cr.water <= 0 ? 'thirst' : 'hunger');
          continue;
        }
      } else if (cr.hp < maxHp(cr)) cr.hp = Math.min(maxHp(cr), cr.hp + dt * 0.5);
      if (!F.node[cr.at]) {
        fall(M, F, cr);
        if (F.crew[k] !== cr) continue;
      }
      if (!cr.job) {
        cr.think -= dt;
        if (cr.think <= 0) {
          cr.think = 0.35 + (cr.id % 7) * 0.05;
          assign(M, F, cr);
        }
        if (!cr.job) {
          cr.act = 'idle';
          continue;
        }
      }
      runJob(M, F, cr, dt);
    }
  }

  function runJob(M, F, cr, dt) {
    const j = cr.job;
    if (cr.path && cr.pi < cr.path.length) {
      if (cr.pver !== F.walkVer && !setGoal(F, cr, cr.goal)) {
        endJob(F, cr);
        return;
      }
      cr.act = 'walk';
      if (!stepAlong(F, cr, dt)) return;
    }
    cr.act = 'work';
    const inc = F.income;
    switch (j.k) {
      case 'op': {
        const room = F.byId.get(j.room);
        if (!room || cr.post !== room.id || !room.enabled) {
          endJob(F, cr);
          return;
        }
        // Leave the post to drink, eat, sleep or heal, but only if there is anything to drink or eat:
        // a condenser hand who walks off in a drought only makes it worse. A grapple hand reeling a piece in
        // finishes first (a few seconds) unless the need is pressing: an arm left mid-haul holds its piece in the air.
        const hold = reeling(F, cr);
        const dry = hold ? 0.12 : 0.28;
        if ((cr.water < dry && canGet(F, 'water', cr.at)) || (cr.food < dry && canGet(F, 'food', cr.at)) || cr.rest < (hold ? 0.08 : 0.2)) endJob(F, cr);
        // Hurt, and a cot is free: they leave the post, which another hand then takes
        else if (!hold && wantsWard(F, cr) && freeCot(F, field(F, cr.at))) endJob(F, cr);
        return;
      }
      case 'dig': {
        const i = j.cell;
        if (!F.mark[i] || !isRockK(F.kind[i])) {
          endJob(F, cr);
          return;
        }
        F.digP[i] += (dt * inc) / (F.kind[i] === RUBBLE ? RUBBLE_TIME : DIG_TIME);
        if (F.digP[i] < 1) return;
        if (!digSafe(F, i)) {
          F.digP[i] = 0.95;
          endJob(F, cr);
          return;
        }
        const v = breakRock(M, F, i, 'dig');
        if (v === 1) cr.carry = { k: 'ore', n: Math.round(6 * inc) };
        else if (v === 2) cr.carry = { k: 'crystal', n: 3 };
        endJob(F, cr);
        return;
      }
      case 'build': {
        const p = planById(F, j.plan);
        if (!p || Object.keys(planNeeds(p)).length) {
          endJob(F, cr);
          return;
        }
        p.prog += dt * inc * (1 + bonusOf(F, 'assembly', 'build'));
        if (p.prog >= specOf(p.type).work) {
          const chk = planReady(F, p);
          if (chk.ok) completePlan(M, F, p);
          else {
            cancelPlan(F, p);
            M.events.push({ t: 'planFailed', side: F.side, type: p.type, why: chk.why });
          }
          endJob(F, cr);
        }
        return;
      }
      case 'haul': {
        if (j.phase === 'get') {
          const src = F.byId.get(j.src);
          const got = src ? Math.min(j.n, Math.floor(src.inv[j.item] || 0)) : 0;
          if (got < 1) {
            endJob(F, cr);
            return;
          }
          src.inv[j.item] -= got;
          cr.carry = { k: j.item, n: got };
          j.n = got;
          j.phase = 'put';
          const dest = j.plan ? planById(F, j.plan) : F.byId.get(j.room);
          const stands = !dest ? [] : j.plan ? planStands(F, dest) : dest.stands || roomStands(F, dest);
          const st = nearest(field(F, cr.at), stands);
          if (!st || !setGoal(F, cr, st.cell)) {
            // Nowhere to take it after all: put it back rather than wander off with it.
            src.inv[j.item] += got;
            cr.carry = null;
            endJob(F, cr);
          } else cr.act = 'walk';
          return;
        }
        if (!cr.carry) {
          endJob(F, cr);
          return;
        }
        let give = 0;
        if (j.plan) {
          const p = planById(F, j.plan);
          if (p) {
            give = Math.min(cr.carry.n, (planNeeds(p)[cr.carry.k] || 0));
            p.have[cr.carry.k] = (p.have[cr.carry.k] || 0) + give;
          }
        } else {
          const room = F.byId.get(j.room);
          if (room) {
            if (room.inc) room.inc[cr.carry.k] = Math.max(0, (room.inc[cr.carry.k] || 0) - j.n);
            give = Math.max(0, Math.min(cr.carry.n, Math.floor(roomCap(room, cr.carry.k, true))));
            if (give > 0) room.inv[cr.carry.k] = (room.inv[cr.carry.k] || 0) + give;
          }
        }
        cr.carry.n -= give;
        F.stats.carried += give;
        if (cr.carry.n <= 0) cr.carry = null;
        endJob(F, cr);
        return;
      }
      case 'repair': {
        if (j.phase === 'get') {
          const src = F.byId.get(j.src);
          const got = src ? Math.min(j.n, Math.floor(src.inv.alloy || 0)) : 0;
          if (got < 1) {
            endJob(F, cr);
            return;
          }
          src.inv.alloy -= got;
          cr.carry = { k: 'alloy', n: got };
          j.phase = 'fix';
          const stands = j.what === 'room' ? (F.byId.get(j.room) || {}).stands || [] : reachFor(F, j.cell);
          const st = nearest(field(F, cr.at), stands);
          if (!st || !setGoal(F, cr, st.cell)) {
            src.inv.alloy += got;
            cr.carry = null;
            endJob(F, cr);
          } else cr.act = 'walk';
          return;
        }
        if (!j.free && (!cr.carry || cr.carry.k !== 'alloy')) {
          endJob(F, cr);
          return;
        }
        if (j.free && !lullOn(M)) {
          endJob(F, cr); // the weather has passed: repairs cost alloy again
          return;
        }
        let hp = 0;
        let max = 0;
        if (j.what === 'room') {
          const room = F.byId.get(j.room);
          if (room) {
            hp = room.hp;
            max = ROOMS[room.type].hp;
          }
        } else if (j.what === 'fix') {
          hp = F.fixHp[j.cell];
          max = F.fix[j.cell] === LADDER ? FIX.ladder.hp : F.fix[j.cell] === BEAM ? FIX.beam.hp : 0;
        } else {
          hp = F.reinf[j.cell];
          max = F.reinf[j.cell] > 0 ? reinfMax(F) : 0;
        }
        if (!max || hp >= max) {
          endJob(F, cr);
          return;
        }
        const amt = Math.min(max - hp, REPAIR_RATE * dt * inc, j.free ? Infinity : cr.carry.n / REPAIR_COST);
        if (j.what === 'room') F.byId.get(j.room).hp += amt;
        else if (j.what === 'fix') F.fixHp[j.cell] += amt;
        else F.reinf[j.cell] += amt;
        if (j.free) return; // nothing in hand to pay with; the check above ends the job once the room is whole
        cr.carry.n -= amt * REPAIR_COST;
        if (cr.carry.n <= 0.01) {
          cr.carry = null;
          endJob(F, cr);
        } else if (hp + amt >= max - 0.01) {
          cr.carry.n = Math.floor(cr.carry.n * 100) / 100;
          if (cr.carry.n < 1) cr.carry = null;
          endJob(F, cr);
        }
        return;
      }
      case 'chase':
      case 'muster':
        endJob(F, cr); // there: they stand to, and the next look sends them on
        return;
      case 'drill': {
        const room = F.byId.get(j.room);
        const yd = room ? ROOMS[room.type].yard : null;
        if (!room || !room.built || !room.enabled || (yd && room.eff <= 0)) {
          endJob(F, cr); // the drill ground is gone, shut or (a yard) unpowered: they stay a worker, and the next draft starts again
          return;
        }
        j.t += yd ? dt * (1 + (yd.rate - 1) * room.eff) : dt;
        if (j.t < DRILL_TIME) return;
        if (soldierCount(F) >= garrisonMax(F)) {
          endJob(F, cr);
          return;
        }
        if (!spend(F, KIT)) {
          endJob(F, cr); // no kit after all: back to work, rather than stand here without ever eating
          return;
        }
        cr.sol = 1;
        if (yd) cr.vet = 1;
        cr.post = 0;
        cr.hp = maxHp(cr);
        endJob(F, cr);
        M.events.push({ t: 'drafted', side: F.side, x: cr.x, y: cr.y });
        return;
      }
      case 'drink':
      case 'eat': {
        const room = F.byId.get(j.room);
        if (room && (room.inv[j.item] || 0) >= 1) {
          room.inv[j.item] -= 1;
          cr[j.item] = 1;
          F.ate[j.item] = (F.ate[j.item] || 0) + 1;
        }
        endJob(F, cr);
        return;
      }
      case 'rest': {
        const room = j.room ? F.byId.get(j.room) : null;
        if (j.room && !room) {
          endJob(F, cr);
          return;
        }
        const ward = room ? ROOMS[room.type].ward : null;
        if (ward) {
          if (room.eff <= 0) {
            endJob(F, cr); // stopped, switched off or out of power: nobody stays in a dead sickbay
            return;
          }
          cr.hp = Math.min(maxHp(cr), cr.hp + ward.rate * room.eff * dt);
          if (cr.hp >= maxHp(cr)) endJob(F, cr);
          return;
        }
        cr.rest = Math.min(1, cr.rest + (room ? REST_RATE : REST_RATE / 3) * dt);
        if (cr.rest >= 1) endJob(F, cr);
        return;
      }
      default:
        endJob(F, cr);
    }
  }

  // ================================================================ rooms at work
  function veinsTouching(F, room) {
    let n = 0;
    for (const [x, y] of around(room.c, room.r, room.w, room.h)) if (inGrid(x, y) && F.kind[idx(x, y)] === STONE && F.vein[idx(x, y)] === 1) n++;
    return n;
  }
  /** The best bonus of one kind among F's built rooms, scaled by how well each is working (staffed, powered, not stopped). Bonuses of a kind do not stack. */
  function bonusOf(F, kind, field) {
    let best = 0;
    for (const room of F.rooms) {
      const b = ROOMS[room.type][kind];
      if (!b || !room.built) continue;
      best = Math.max(best, b[field] * room.eff);
    }
    return best;
  }
  /**
   * Battery banks pool their charge. Surplus power (supply less demand) charges them, up to 12 a second a bank, and a
   * shortfall is made up from them at the same rate until they are empty; the extra is returned so the caller can add
   * it to the supply. A stopped or switched-off bank neither charges nor gives, and a bank is never a demand.
   * F.power gets the pool: `stored` and `cap` over every built bank, and `flow` (positive while charging).
   */
  function batteryStep(F, net, dt) {
    let stored = 0;
    let cap = 0;
    let flow = 0;
    let drawn = 0;
    let left = Math.abs(net) * dt;
    for (const room of F.rooms) {
      const b = ROOMS[room.type].battery;
      if (!b || !room.built) continue;
      cap += b.cap;
      if (room.stun <= 0 && room.enabled) {
        const room1 = Math.min(left, b.rate * dt);
        if (net > 0) {
          const take = Math.min(room1, b.cap - room.charge);
          room.charge += take;
          left -= take;
          flow += take / dt;
        } else {
          const give = Math.min(room1, room.charge);
          room.charge -= give;
          left -= give;
          drawn += give / dt;
          flow -= give / dt;
        }
      }
      stored += room.charge;
    }
    F.power.stored = stored;
    F.power.cap = cap;
    F.power.flow = flow;
    return drawn;
  }
  function genOf(room) {
    const s = ROOMS[room.type];
    return s.gen ? s.gen + (s.genDepth ? s.genDepth * Math.max(0, room.r - SKY + 0.5) : 0) : 0;
  }
  function work(M, F, dt) {
    const inc = F.income;
    const reach = F.prodOk || (F.prodOk = {}); // made by rooms the crew can walk to: what the panel's "runs dry in" counts on
    for (const k of RES) {
      F.prod[k] = 0;
      F.use[k] = 0;
      reach[k] = 0;
    }
    for (const room of F.rooms) room.here = 0;
    for (const cr of F.crew) {
      const j = cr.job;
      if (j && j.k === 'op' && cr.act === 'work') {
        const room = F.byId.get(j.room);
        if (room) room.here++;
      }
    }
    conditions(M, F, dt);
    let supply = 0;
    let demand = 0;
    let beds = 0;
    for (const room of F.rooms) {
      const s = ROOMS[room.type];
      if (!room.built) continue;
      if (s.beds) beds += s.beds;
      room.staff = s.crew ? Math.min(1, room.here / s.crew) : room.enabled ? 1 : 0;
      // A stopped room keeps its crew (so the posts and the AI's counts are undisturbed) but makes and draws no power.
      if (room.stun > 0) continue;
      supply += genOf(room) * room.staff;
      if (room.staff > 0 && s.power) demand += s.power;
    }
    F.beds = beds;
    F.power.supply = supply;
    F.power.demand = demand;
    const drawn = batteryStep(F, supply - demand, dt);
    F.power.ratio = demand > 0 ? Math.min(1, (supply + drawn) / demand) : 1;
    for (const room of F.rooms) {
      const s = ROOMS[room.type];
      room.eff = room.staff * (s.power ? F.power.ratio : 1);
      if (s.mount === 'face' && !s.indirect && !canSee(F, room)) room.eff = 0;
      if (room.stun > 0) room.eff = 0;
      if ((s.sentry || s.shield) && ionOn(M)) room.eff = 0; // an ion storm puts the powered defences out
      if (room.snag) stallSnag(M, F, room, dt); // before the skip below: an idle arm never reaches grapple()
      if (room.eff <= 0 || !room.built) continue;
      if (s.out) {
        let frac = room.eff;
        let short = '';
        if (s.in) {
          for (const k in s.in) {
            const f = (room.inv[k] || 0) / (s.in[k] * dt);
            if (f < frac) {
              frac = f;
              short = k;
            }
          }
        }
        let mul = inc * wxMul(M, room.type);
        if (s.vein) mul *= 1 + (s.vein / s.out.ore) * veinsTouching(F, room);
        if (s.depthGain) mul *= 1 + s.depthGain * Math.max(0, room.r - SKY); // water drawn from deep rock: more the deeper it sits
        const cap = s.buf || BUF;
        let full = false;
        for (const k in s.out) {
          const f = (cap - (room.inv[k] || 0)) / (s.out[k] * mul * dt);
          if (f < frac) {
            frac = f;
            full = true;
            short = '';
          }
        }
        frac = Math.max(0, frac);
        if (s.in) {
          for (const k in s.in) {
            room.inv[k] = Math.max(0, (room.inv[k] || 0) - s.in[k] * frac * dt);
            F.use[k] += s.in[k] * frac;
          }
        }
        for (const k in s.out) {
          const v = s.out[k] * mul * frac;
          room.inv[k] = (room.inv[k] || 0) + v * dt;
          F.prod[k] += v;
          if (!room.cut) reach[k] += v;
        }
        room.status = frac < room.eff * 0.98 ? (short ? `needs ${short}` : full ? 'shelves full' : 'working') : 'working';
      }
      if (s.research) {
        if (!F.project || F.tech[F.project]) pickProject(M, F);
        const node = F.project && TECH[F.project];
        if (!node) room.status = 'nothing left';
        else {
          let rate = s.research * room.eff * inc;
          if (node.crystal) {
            const need = 0.01 * rate * dt;
            if ((room.inv.crystal || 0) >= need) room.inv.crystal -= need;
            else rate = 0;
          }
          room.status = rate > 0 ? 'researching' : 'needs crystal';
          F.tprog[node.id] = (F.tprog[node.id] || 0) + rate * dt;
          if (F.tprog[node.id] >= node.cost) techDone(M, F, node.id);
        }
      }
      if (room.type === 'grapple') grapple(M, F, room, dt);
    }
    passThrough(F);
    // Smoothed net flow of each item: made, less used by the works, less eaten and drunk.
    for (const k of RES) {
      const eaten = (F.ate[k] || 0) / dt;
      F.ate[k] = 0;
      const v = F.prod[k] - F.use[k] - eaten;
      F.net[k] = (F.net[k] || 0) + (v - (F.net[k] || 0)) * Math.min(1, dt / 90);
    }
    // When alloy runs low the core's fabricator scrapes a little together, so no hold is ever stuck.
    const t = F.totals || {};
    const core = F.byId.get(F.coreId);
    if (core && (t.alloy || 0) < SCRAP_BELOW) {
      core.inv.alloy = (core.inv.alloy || 0) + SCRAP * inc * dt;
      F.prod.alloy += SCRAP * inc;
    }
    // Alloy made lately (a two-minute average), for telling how far a side has fallen behind.
    F.made = (F.made || 0) + ((F.prod.alloy || 0) - (F.made || 0)) * Math.min(1, dt / 120);
    // New hands come while there are spare bunks, water and food.
    // A skeleton crew always turns up, so a hold that lost everyone can start again.
    if (F.crew.length < F.beds && (((t.water || 0) >= 4 && (t.food || 0) >= 4) || workerCount(F) < 3)) {
      F.arriveT += dt * inc * (1 + bonusOf(F, 'mess', 'arrive'));
      if (F.arriveT >= ARRIVE) {
        F.arriveT = 0;
        if (core) {
          const cr = addCrew(F, core.c + (F.nextCrew % 2), core.r + core.h - 1);
          M.events.push({ t: 'arrive', side: F.side, x: cr.x, y: cr.y });
        }
      }
    }
  }
  /** Rooms that share a wall: rebuilt whenever rooms change. */
  function neighbours(F) {
    if (F.nbVer === F.ver) return;
    F.nbVer = F.ver;
    for (const room of F.rooms) {
      const ids = new Set();
      for (const [x, y] of around(room.c, room.r, room.w, room.h)) {
        const id = roomOn(F, x, y);
        if (id && id !== room.id) ids.add(id);
      }
      room.nb = [...ids];
    }
  }
  /** Does this room take item k straight through the wall? Works that use it, guns that fire it, stores. */
  function takes(F, room, k) {
    const s = ROOMS[room.type];
    if (!room.built) return 0;
    if (s.in && s.in[k] != null) return 2;
    if (s.mag && s.mag[k] != null) return 2;
    if (s.feed && s.feed.cap[k] != null) return 2;
    if (s.research && k === 'crystal') return 2;
    if (s.store && !stockFull(F, k)) return 1;
    return 0;
  }
  /**
   * The stores keep only so much water, food and ore, so they don't fill up with it and leave no
   * shelf for alloy. Past that it waits on the works' own shelves.
   */
  function stockCap(F, k) {
    if (k === 'water' || k === 'food') return 40 + F.crew.length * 3;
    if (k === 'ore') return 160;
    return Infinity;
  }
  function stockFull(F, k) {
    return (F.held ? F.held[k] || 0 : 0) >= stockCap(F, k);
  }
  /** Works pass what they make to rooms they touch that want it, with no one carrying it. */
  function passThrough(F) {
    neighbours(F);
    for (const room of F.rooms) {
      const s = ROOMS[room.type];
      if (!room.built || !room.nb.length || s.store) continue;
      if (!s.out && room.type !== 'grapple') continue;
      for (const k in room.inv) {
        if (room.inv[k] < 1 || !offered(room, k)) continue;
        for (const pass of [2, 1]) {
          for (const id of room.nb) {
            if (room.inv[k] < 1) break;
            const o = F.byId.get(id);
            if (!o || takes(F, o, k) !== pass) continue;
            const n = Math.min(Math.floor(room.inv[k] - (room.res && room.res[k] ? room.res[k] : 0)), Math.floor(roomCap(o, k, true)));
            if (n < 1) continue;
            room.inv[k] -= n;
            o.inv[k] = (o.inv[k] || 0) + n;
            o.fed = 1;
          }
        }
      }
    }
  }
  /**
   * An arm left without crew or power mid-snag would hold its piece for ever, so after a while the hook lets go and
   * another arm can take it. Only continuous idleness counts, and an arm that is switched off or unpowered is judged
   * sooner than one whose operator has just gone for a drink: that one is back well inside SNAG_BREAK.
   */
  /** Is this crew member at work on a grapple arm that has a piece on its hook? They see it in before leaving. */
  function reeling(F, cr) {
    const j = cr.job;
    if (!j || j.k !== 'op' || cr.act !== 'work') return false;
    const room = F.byId.get(j.room);
    return !!room && room.type === 'grapple' && room.snag > 0 && room.enabled && cr.post === room.id;
  }
  function stallSnag(M, F, room, dt) {
    if (room.eff >= 0.05) {
      room.snagStall = 0;
      return;
    }
    room.snagStall = (room.snagStall || 0) + dt;
    const gone = !room.enabled || F.power.ratio < 0.05;
    if (room.snagStall <= (gone ? SNAG_STALL : SNAG_BREAK)) return;
    const id = room.snag;
    room.snag = 0; // wreckage() sees the arm no longer holds it and frees the piece
    room.snagT = 0;
    room.snagStall = 0;
    if (F.ai) delete F.ai.seen[id]; // the AI marks a piece it has sent an arm for as done: let it order this one again
    M.events.push({ t: 'snagLost', side: F.side, id: room.id, piece: id, ordered: !!room.snagOrdered });
    room.snagOrdered = false;
  }
  function grapple(M, F, room, dt) {
    if (room.snag) {
      room.snagT += dt * room.eff;
      if (room.snagT >= (room.snagDur || SNAG_TIME)) finishSnag(M, F, room);
      return;
    }
    if (invTotal(room) >= BUF) {
      room.status = 'shelves full';
      return;
    }
    if (!room.built || room.eff <= 0 || !canSee(F, room)) return;
    if (lullOn(M)) {
      room.status = 'ceasefire'; // reeled in until the weather passes
      return;
    }
    room.status = 'watching';
    // Small pieces drifting close are taken on its own; rare ones wait for an order.
    const p = nearestWreck(M, F, room, AUTO_REACH, false);
    if (p) startSnag(M, F, room, p);
  }

  // ================================================================ the rock settles
  function collapses(M, F, dt) {
    structure(F);
    for (let i = 0; i < N; i++) {
      if (F.weak[i]) {
        if (F.kind[i] !== OPEN) continue;
        const was = F.crack[i];
        F.crack[i] += dt * quakeMul(M);
        if (was < 1 && F.crack[i] >= 1) M.events.push({ t: 'cracking', side: F.side, c: colOf(i), r: rowOf(i) });
        if (F.crack[i] >= CRACK_TIME) caveIn(M, F, i);
      } else if (F.crack[i] > 0) F.crack[i] = Math.max(0, F.crack[i] - dt * 3);
    }
  }
  /** The ceiling over a run of unheld cells comes down and fills them to the floor. It stops at the core: rooms above it fall, the core stands. */
  function caveIn(M, F, i) {
    const r = rowOf(i);
    let a = colOf(i);
    let b = a;
    while (a > 0 && F.weak[idx(a - 1, r)] && F.kind[idx(a - 1, r)] === OPEN) a--;
    while (b < GW - 1 && F.weak[idx(b + 1, r)] && F.kind[idx(b + 1, r)] === OPEN) b++;
    const cells = new Set();
    for (let c = a; c <= b; c++) {
      for (let y = r; y < r + 3 && y < GH; y++) {
        const j = idx(c, y);
        if (F.kind[j] !== OPEN || isCoreCell(F, j)) break;
        cells.add(j);
      }
    }
    hurtCrewAt(M, F, cells, 999);
    for (const j of cells) {
      const rid = F.roomAt[j];
      if (rid) {
        const room = F.byId.get(rid);
        if (room) destroyRoom(M, F, room, 'crushed');
      }
      for (const pid of [F.planAt[j], F.beamAt[j]]) {
        const p = pid ? planById(F, pid) : null;
        if (p) cancelPlan(F, p);
      }
    }
    const lost = [];
    for (const j of cells) {
      if (F.fix[j]) lost.push([j, F.fix[j] === LADDER ? 'ladder' : 'beam']);
      F.fix[j] = 0;
      F.fixHp[j] = 0;
      F.kind[j] = RUBBLE;
      F.rockHp[j] = RUBBLE_HP;
      F.crack[j] = 0;
      F.weak[j] = 0;
    }
    touch(F);
    structure(F);
    for (const [j, type] of lost) placePlan(M, F, type, colOf(j), rowOf(j), { rebuild: true });
    F.stats.collapses++;
    M.events.push({ t: 'collapse', side: F.side, r, c0: a, c1: b, cells: [...cells] });
  }
  function exposedRock(F, c, r) {
    return isAir(F, c - 1, r) || isAir(F, c + 1, r) || isAir(F, c, r - 1) || isAir(F, c, r + 1);
  }
  function corrode(M, F, dt) {
    for (let i = 0; i < N; i++) {
      if (F.reinf[i] <= 0) continue;
      if (!exposedRock(F, colOf(i), rowOf(i))) continue;
      F.reinf[i] -= CORRODE * dt;
      if (F.reinf[i] <= 0) {
        F.reinf[i] = 0;
        touch(F);
      }
    }
  }

  // ================================================================ wreckage rising from the valley
  // Pieces of old wrecks drift up out of the valley on the updraft. Grapple arms take the small ones
  // that come close on their own; the rare ones (crystal pods, whole hulls) ride further out and need
  // a click, or the AI's attention, before they rise out of reach.
  const AUTO_REACH = 560; // px from an arm's tip within which it takes common pieces by itself
  const CLICK_REACH = 1250; // and how far out it will go after a piece it is sent for
  const COMMON_EVERY = [24, 38]; // seconds between pieces rising near each cliff
  const RARE_EVERY = [70, 110];
  const MAX_FACE_X = (GW - 2) * C; // the most the cliff can stick out: pieces spawn clear of it
  function wreckLoot(M, kind, rnd) {
    if (kind === 'crate') return { alloy: 45 + Math.round(rnd(M) * 20), shells: 20 + Math.round(rnd(M) * 10), ore: 8 + Math.round(rnd(M) * 4) };
    if (kind === 'crystal') return { crystal: 5 + Math.floor(rnd(M) * 4), alloy: 10 + Math.round(rnd(M) * 10) };
    if (kind === 'hulk') return { alloy: 45 + Math.round(rnd(M) * 25) };
    const loot = { ore: 7 + Math.round(rnd(M) * 8) };
    if (rnd(M) < 0.3) loot.alloy = 4 + Math.round(rnd(M) * 5);
    if (rnd(M) < 0.15) loot.crystal = 1;
    return loot;
  }
  /**
   * A piece rises near `side`'s cliff. `anywhere` scatters it up the chasm, for the first minute. `rnd` is the random source
   * (the match's own, or the events' when an event sends it) and `crate` makes it a supply crate.
   */
  function spawnWreck(M, side, rare, anywhere, rnd = rand, crate = false) {
    const kind = crate ? 'crate' : rare ? (rnd(M) < 0.65 ? 'crystal' : 'hulk') : 'scrap';
    const off = rare ? 500 + rnd(M) * 260 : 40 + rnd(M) * 260;
    const y = anywhere ? 150 + rnd(M) * (BOTTOM_Y - 250) : BOTTOM_Y + 40 + rnd(M) * 160;
    const x = side === 0 ? MAX_FACE_X + off : WORLD_W - MAX_FACE_X - off;
    const p = {
      id: M.nextWreck++,
      side,
      kind,
      rare,
      x,
      y,
      vy: -(18 + rnd(M) * 12),
      drift: (side === 0 ? 1 : -1) * (2 + rnd(M) * 7), // slowly out towards the middle
      phase: rnd(M) * 6.28,
      loot: wreckLoot(M, kind, rnd),
      snag: 0,
      by: -1,
      age: 0,
    };
    M.wreck.push(p);
    M.events.push({ t: 'wreck', side, id: p.id, rare });
  }
  /** The nearest free piece within `reach` of an arm's tip. */
  function nearestWreck(M, F, room, reach, rareToo) {
    const tip = muzzle(F, room);
    let best = null;
    for (const p of M.wreck) {
      if (p.snag || (p.rare && !rareToo)) continue;
      const d = Math.hypot(p.x - tip.x, p.y - tip.y);
      if (d <= reach && (!best || d < best.d)) best = { p, d };
    }
    return best ? best.p : null;
  }
  function startSnag(M, F, room, p, ordered) {
    const tip = muzzle(F, room);
    const d = Math.hypot(p.x - tip.x, p.y - tip.y);
    room.snag = p.id;
    room.snagT = 0;
    room.snagStall = 0;
    room.snagOrdered = !!ordered; // sent for by a click (or the AI's order), not taken on its own: the game toasts those
    room.snagDur = Math.max(3, Math.min(10, 2 + d / 150)); // out and back
    p.snag = room.id;
    p.by = F.side;
  }
  /** Send a grapple after a piece. Returns '' or why not. */
  function snagWreck(M, side, wreckId) {
    const p = M.wreck.find((x) => x.id === wreckId);
    if (!p || p.snag) return 'Gone';
    if (lullOn(M)) return 'The weather keeps the grapples in';
    const F = M.sides[side];
    let best = null;
    let any = false;
    for (const room of F.rooms) {
      if (room.type !== 'grapple' || !room.built) continue;
      any = true;
      if (room.snag || room.eff <= 0 || !canSee(F, room)) continue;
      const tip = muzzle(F, room);
      const d = Math.hypot(p.x - tip.x, p.y - tip.y);
      if (d <= CLICK_REACH && (!best || d < best.d)) best = { room, d };
    }
    if (!best) return any ? 'No free grapple can reach it' : 'Build a Grapple Arm on the cliff face first';
    startSnag(M, F, best.room, p, true);
    return '';
  }
  function finishSnag(M, F, room) {
    const p = M.wreck.find((x) => x.id === room.snag);
    room.snag = 0;
    room.snagT = 0;
    if (!p) return;
    M.wreck.splice(M.wreck.indexOf(p), 1);
    const got = {};
    for (const k in p.loot) got[k] = Math.max(1, Math.round(p.loot[k] * (k === 'crystal' ? 1 : F.income)));
    for (const k in got) room.inv[k] = (room.inv[k] || 0) + got[k];
    F.stats.hauls++;
    M.events.push({ t: 'salvage', side: F.side, id: room.id, got, rare: p.rare, ordered: !!room.snagOrdered });
    room.snagOrdered = false;
  }
  function wreckage(M, dt) {
    for (let s = 0; s < 2; s++) {
      M.wreckT[s] -= dt;
      if (M.wreckT[s] <= 0) {
        M.wreckT[s] = COMMON_EVERY[0] + rand(M) * (COMMON_EVERY[1] - COMMON_EVERY[0]);
        spawnWreck(M, s, false, false);
      }
      M.rareT[s] -= dt;
      if (M.rareT[s] <= 0) {
        M.rareT[s] = RARE_EVERY[0] + rand(M) * (RARE_EVERY[1] - RARE_EVERY[0]);
        spawnWreck(M, s, true, false);
      }
    }
    for (let i = M.wreck.length - 1; i >= 0; i--) {
      const p = M.wreck[i];
      p.age += dt;
      if (p.snag) {
        // A piece on a hook stays put until it is reeled in; if the arm is gone it is let go.
        const F = M.sides[p.by];
        const room = F && F.byId.get(p.snag);
        if (room && room.snag === p.id) continue;
        p.snag = 0;
        p.by = -1;
      }
      p.y += p.vy * dt;
      p.x += (p.drift + Math.sin(M.time * 0.5 + p.phase) * 9) * dt;
      if (p.y < -260) M.wreck.splice(i, 1);
    }
  }

  // ================================================================ standing
  /** Core health as a share of full: 0 once it is gone. */
  function coreShare(F) {
    const core = F.byId.get(F.coreId);
    return core ? core.hp / ROOMS.core.hp : 0;
  }
  /**
   * Is this side far behind its foe? Its core 30 points weaker than theirs, under 60% of their crew, or making under 60% of the
   * alloy they do (two-minute averages). Never in the first two minutes of the war, while both are still getting their guns up.
   */
  function farBehind(M, side) {
    if (M.time - M.warAt < 120) return false;
    const F = M.sides[side];
    const foe = M.sides[1 - side];
    if (coreShare(foe) - coreShare(F) >= 0.3) return true;
    if (F.crew.length < foe.crew.length * 0.6) return true;
    return (F.made || 0) < (foe.made || 0) * 0.6;
  }

  // ================================================================ random events
  // Off unless the match is made with `events: true` (the game does; most tests do not). The first event comes between EV_FIRST[0]
  // and EV_FIRST[1] seconds after the war begins, then one every EV_EVERY seconds after the last one ends, never the same kind twice
  // running. Their moments and what they spawn come from a stream of their own (M.ev.rs), so a seed always has its events at the same times.
  //   tremor: announced first, then the ground shakes for QUAKE_TIME seconds and every unheld ceiling cracks QUAKE_MUL times as fast, in
  //           both holds. The announcement comes BASE_WARN seconds ahead, or the sensor's own warn time to a hold with a working Seismic Sensor
  //           (judged at the moment the tremor is chosen: a sensor that comes up later hears nothing early).
  //   supply: a crate rises near each cliff at once, a rare piece with alloy, shells and ore, to be caught like any other.
  //   storm:  for STORM_TIME seconds a piece of scrap rises near each cliff every STORM_EVERY seconds, and a rare piece to start it.
  const EV_FIRST = [120, 180];
  const EV_EVERY = [150, 260];
  const EV_KINDS = { tremor: 3, supply: 3, storm: 2 };
  const BASE_WARN = 5;
  const QUAKE_TIME = 10;
  const QUAKE_MUL = 4;
  const STORM_TIME = 20;
  const STORM_EVERY = 2;
  /** The events' own random numbers, with their state in M.ev.rs. */
  function randEv(M) {
    const e = M.ev;
    e.rs = (e.rs + 0x6d2b79f5) >>> 0;
    let t = e.rs;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function newEv(M) {
    const e = { rs: (Math.imul(M.seed, 0x9e3779b1) ^ 0x5bd1e995) >>> 0, at: 0, phase: '', kind: '', last: '', n: 0, strike: 0, end: 0, told: [0, 0], sensed: [0, 0], pace: 0 };
    M.ev = e;
    e.at = M.warAt + EV_FIRST[0] + randEv(M) * (EV_FIRST[1] - EV_FIRST[0]);
    return e;
  }
  /** The first working Seismic Sensor (built, powered, switched on, not stunned), or null. A room set back to unbuilt keeps its last `eff`, so `built` is checked too. */
  function sensorFor(F) {
    for (const room of F.rooms) if (room.built && room.eff > 0 && ROOMS[room.type].sensor) return room;
    return null;
  }
  const quakeMul = (M) => (M.ev && M.ev.phase === 'quake' ? QUAKE_MUL : 1);
  function evNext(M) {
    M.ev.phase = '';
    M.ev.kind = '';
    M.ev.at = M.time + EV_EVERY[0] + randEv(M) * (EV_EVERY[1] - EV_EVERY[0]);
  }
  function eventStep(M, dt) {
    const e = M.ev;
    if (e.phase === '') {
      if (M.time < e.at) return;
      if (lullNear(M)) {
        e.at = M.wx.end + 30; // nothing comes up the chasm or shakes the holds while the weather holds the guns
        return;
      }
      const kinds = Object.keys(EV_KINDS).filter((k) => k !== e.last);
      let roll = randEv(M) * kinds.reduce((n, k) => n + EV_KINDS[k], 0);
      let kind = kinds[kinds.length - 1];
      for (const k of kinds) {
        roll -= EV_KINDS[k];
        if (roll < 0) {
          kind = k;
          break;
        }
      }
      e.last = kind;
      e.kind = kind;
      e.n++;
      if (kind === 'tremor') {
        const warn = ROOMS.seismic.sensor.warn;
        e.phase = 'warn';
        e.strike = M.time + warn;
        for (let s = 0; s < 2; s++) {
          e.sensed[s] = sensorFor(M.sides[s]) ? 1 : 0;
          e.told[s] = e.sensed[s];
          if (e.sensed[s]) M.events.push({ t: 'tremor', phase: 'warn', side: s, in: warn });
        }
      } else if (kind === 'supply') {
        for (let s = 0; s < 2; s++) {
          spawnWreck(M, s, true, false, randEv, true);
          M.events.push({ t: 'supply', side: s });
        }
        evNext(M);
      } else {
        e.phase = 'storm';
        e.end = M.time + STORM_TIME;
        e.pace = 0;
        for (let s = 0; s < 2; s++) {
          spawnWreck(M, s, true, false, randEv);
          M.events.push({ t: 'storm', side: s });
        }
      }
      return;
    }
    if (e.phase === 'warn') {
      for (let s = 0; s < 2; s++) {
        if (!e.told[s] && M.time >= e.strike - BASE_WARN) {
          e.told[s] = 1;
          M.events.push({ t: 'tremor', phase: 'warn', side: s, in: Math.max(0, Math.round(e.strike - M.time)) });
        }
      }
      if (M.time >= e.strike) {
        e.phase = 'quake';
        e.end = M.time + QUAKE_TIME;
        for (let s = 0; s < 2; s++) M.events.push({ t: 'tremor', phase: 'quake', side: s });
      }
    } else if (e.phase === 'quake') {
      if (M.time >= e.end) {
        for (let s = 0; s < 2; s++) M.events.push({ t: 'tremor', phase: 'over', side: s });
        evNext(M);
      }
    } else if (e.phase === 'storm') {
      e.pace += dt;
      while (e.pace >= STORM_EVERY) {
        e.pace -= STORM_EVERY;
        for (let s = 0; s < 2; s++) spawnWreck(M, s, false, false, randEv);
      }
      if (M.time >= e.end) evNext(M);
    }
  }

  // ================================================================ weather
  // Off unless the match is made with `weather: true` (the game does). Its moments come from a stream of their own (M.wx.rs), so the
  // match's other dice and the random events' (M.ev.rs) are not moved by it.
  //   The opening ceasefire has a cause, one of WX_KINDS picked at the start (M.wx.open). It changes nothing else.
  //   Lulls: from WX_FROM seconds into the war, a roll every WX_CHECK seconds, WX_CHANCE[1] while either side is far behind (farBehind)
  //   and WX_CHANCE[0] otherwise, none within WX_GAP of the last. WX_WARN seconds of warning (blimps turn home with whoever is still
  //   aboard, and none can set out), then for WX_LEN seconds (WX_LEN_BEHIND when it was rolled with a side far behind) the guns of
  //   both sides are silent: no gun or flak fires, grapple arms reel in and hold, gun crews leave their posts while more than 45 s
  //   are left, and repairs cost no alloy.
  //     gale:    when it blows over, scrap lands near each cliff: a rare piece and WX_GALE_SCRAP common ones.
  //     eclipse: nothing more. Too dark to aim.
  //     ion:     powered defences go down as well: sentry guns and shield projectors.
  //     fog:     condensers and fog collectors make WX_FOG_MUL times their water.
  //   Boons, from WX_BOON_FIRST after the war begins and every WX_BOON_EVERY after the last ends, never during a lull:
  //     rich:   mines make WX_RICH_MUL times their ore for WX_RICH_TIME seconds, both sides.
  //     dew:    WX_DEW_WATER water into each hold's stores, and condensers and fog collectors make WX_DEW_MUL times for WX_DEW_TIME.
  //     relief: WX_RELIEF new hands come in to the side with fewer crew; only while one side has under WX_RELIEF_BELOW of the other's.
  const WX_KINDS = ['gale', 'eclipse', 'ion', 'fog'];
  const WX_FROM = 600;
  const WX_CHECK = 30;
  const WX_CHANCE = [0.025, 0.12];
  const WX_GAP = 360;
  const WX_WARN = 20;
  const WX_LEN = [70, 100];
  const WX_LEN_BEHIND = [150, 210];
  const WX_GALE_SCRAP = 3;
  const WX_FOG_MUL = 3;
  const WX_BOON_FIRST = [420, 720];
  const WX_BOON_EVERY = [480, 780];
  const WX_RICH_MUL = 2;
  const WX_RICH_TIME = 180;
  const WX_DEW_WATER = 60;
  const WX_DEW_MUL = 2;
  const WX_DEW_TIME = 120;
  const WX_RELIEF = [3, 4];
  const WX_RELIEF_BELOW = 0.75;
  const WX_WATER = new Set(['condenser', 'fogcol']);
  /** The weather's own random numbers, with their state in M.wx.rs. */
  function randWx(M) {
    const w = M.wx;
    w.rs = (w.rs + 0x6d2b79f5) >>> 0;
    let t = w.rs;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function newWx(M) {
    let h = (M.seed ^ 0x2c1b3c6d) >>> 0; // mixed hard, so neighbouring seeds do not open alike
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h = (h ^ (h >>> 16)) >>> 0;
    const w = { rs: h, open: '', kind: '', phase: '', start: 0, end: 0, last: '', long: 0, n: 0, check: 0, boon: '', boonEnd: 0, boonAt: 0, nb: 0 };
    M.wx = w;
    w.open = WX_KINDS[Math.floor(randWx(M) * WX_KINDS.length)];
    w.check = M.warAt + WX_FROM;
    w.boonAt = M.warAt + WX_BOON_FIRST[0] + randWx(M) * (WX_BOON_FIRST[1] - WX_BOON_FIRST[0]);
    return w;
  }
  /** A lull is on: the guns of both sides are silent. */
  const lullOn = (M) => !!M.wx && M.wx.phase === 'on';
  /** A lull is coming or on: no blimp sets out. */
  const lullNear = (M) => !!M.wx && (M.wx.phase === 'warn' || M.wx.phase === 'on');
  /** No gun may fire: the opening ceasefire or a lull. */
  const gunsSilent = (M) => M.ceasefire > 0 || lullOn(M);
  /** Seconds until the guns may fire again (0 if they may now). */
  const quietLeft = (M) => Math.max(M.ceasefire, lullOn(M) ? M.wx.end - M.time : 0);
  /** What the weather does to a room's output. */
  function wxMul(M, type) {
    const w = M.wx;
    if (!w) return 1;
    if (WX_WATER.has(type)) return Math.max(w.phase === 'on' && w.kind === 'fog' ? WX_FOG_MUL : 1, w.boon === 'dew' ? WX_DEW_MUL : 1);
    if (type === 'mine' && w.boon === 'rich') return WX_RICH_MUL;
    return 1;
  }
  /** Powered defences down: an ion storm is on. */
  const ionOn = (M) => lullOn(M) && M.wx.kind === 'ion';
  /** Start a lull of `kind` now: `warn` seconds of warning, then `len` seconds of silence. The game's debug hook and the tests use it too. */
  function startLull(M, kind, len, warn = WX_WARN, long = 0) {
    const w = M.wx;
    w.kind = kind;
    w.last = kind;
    w.long = long ? 1 : 0;
    w.n++;
    w.phase = 'warn';
    w.start = M.time + warn;
    w.end = w.start + len;
    // Blimps turn for home with whoever is still aboard.
    for (const b of M.blimps) {
      if (b.phase === 'leave') continue;
      b.phase = 'leave';
      b.t = 0;
      M.events.push({ t: 'blimpTurned', side: b.owner, id: b.id, n: b.cargo.length });
    }
    M.events.push({ t: 'lull', phase: 'warn', kind, in: warn, len, long: w.long });
    if (warn <= 0) wxStep(M, 0);
  }
  function lullBegins(M) {
    // Grapple arms reel in: a hook more than halfway through its run brings its piece home, one short of that lets go of it.
    for (const F of M.sides) {
      for (const room of F.rooms) {
        if (room.type !== 'grapple' || !room.snag) continue;
        if (room.snagT >= (room.snagDur || SNAG_TIME) / 2) finishSnag(M, F, room);
        else {
          const p = M.wreck.find((x) => x.id === room.snag);
          if (p) {
            p.snag = 0;
            p.by = -1;
          }
          room.snag = 0;
          room.snagT = 0;
          room.snagStall = 0;
          room.snagOrdered = false;
        }
      }
    }
  }
  function lullEnds(M) {
    if (M.wx.kind !== 'gale') return;
    for (let s = 0; s < 2; s++) {
      spawnWreck(M, s, true, false, randWx);
      for (let k = 0; k < WX_GALE_SCRAP; k++) spawnWreck(M, s, false, false, randWx);
    }
  }
  /** Water into a hold's stores, the core first, as far as there is room. Returns how much went in. */
  function addWater(F, n) {
    let left = n;
    const core = F.byId.get(F.coreId);
    const stores = F.rooms.filter((r) => r.built && ROOMS[r.type].store && !r.cut).sort((a, b) => (b === core) - (a === core));
    for (const room of stores) {
      if (left <= 0) break;
      const put = Math.max(0, Math.min(left, roomCap(room, 'water', true)));
      room.inv.water = (room.inv.water || 0) + put;
      left -= put;
    }
    return n - left;
  }
  /** Start a boon now. `side` picks who the relief goes to (by default the side with fewer crew). The tests use it too. */
  function startBoon(M, kind, side) {
    const w = M.wx;
    w.nb++;
    if (kind === 'relief') {
      const F = M.sides[side];
      const n = WX_RELIEF[0] + Math.floor(randWx(M) * (WX_RELIEF[1] - WX_RELIEF[0] + 1));
      const core = F.byId.get(F.coreId);
      const at = core.stands && core.stands.length ? core.stands[0] : roomStands(F, core)[0];
      for (let k = 0; k < n; k++) addCrew(F, colOf(at), rowOf(at));
      M.events.push({ t: 'boon', kind, side, n });
      w.boonAt = M.time + WX_BOON_EVERY[0] + randWx(M) * (WX_BOON_EVERY[1] - WX_BOON_EVERY[0]);
      return;
    }
    w.boon = kind;
    w.boonEnd = M.time + (kind === 'rich' ? WX_RICH_TIME : WX_DEW_TIME);
    const got = [0, 0];
    if (kind === 'dew') for (const F of M.sides) got[F.side] = addWater(F, WX_DEW_WATER);
    M.events.push({ t: 'boon', kind, phase: 'on', left: w.boonEnd - M.time, water: got });
    w.boonAt = w.boonEnd + WX_BOON_EVERY[0] + randWx(M) * (WX_BOON_EVERY[1] - WX_BOON_EVERY[0]);
  }
  /** Which boon comes next: a relief only while one side is well short of crew, and then most likely. Returns [kind, side]. */
  function pickBoon(M) {
    const [a, b] = M.sides;
    const few = a.crew.length < b.crew.length * WX_RELIEF_BELOW ? 0 : b.crew.length < a.crew.length * WX_RELIEF_BELOW ? 1 : -1;
    const pool = [['rich', 1], ['dew', 1]];
    if (few >= 0) pool.push(['relief', 2]);
    let roll = randWx(M) * pool.reduce((n, e) => n + e[1], 0);
    for (const [k, wt] of pool) {
      roll -= wt;
      if (roll < 0) return [k, few];
    }
    return [pool[pool.length - 1][0], few];
  }
  function wxStep(M, dt) {
    const w = M.wx;
    if (w.phase === 'warn' && M.time >= w.start) {
      w.phase = 'on';
      lullBegins(M);
      M.events.push({ t: 'lull', phase: 'on', kind: w.kind, left: w.end - M.time, long: w.long });
    }
    if (w.phase === 'on' && M.time >= w.end) {
      w.phase = '';
      w.check = M.time + WX_GAP;
      lullEnds(M);
      M.events.push({ t: 'lull', phase: 'over', kind: w.kind });
      w.kind = '';
      w.long = 0;
    }
    if (w.boon && M.time >= w.boonEnd) {
      M.events.push({ t: 'boon', kind: w.boon, phase: 'over' });
      w.boon = '';
    }
    if (M.ceasefire > 0 || M.over) return;
    if (w.phase === '' && M.time >= w.check) {
      w.check = M.time + WX_CHECK;
      const behind = farBehind(M, 0) || farBehind(M, 1);
      if (randWx(M) < WX_CHANCE[behind ? 1 : 0]) {
        const kinds = WX_KINDS.filter((k) => k !== w.last);
        const kind = kinds[Math.floor(randWx(M) * kinds.length)];
        const len = behind ? WX_LEN_BEHIND : WX_LEN;
        startLull(M, kind, len[0] + randWx(M) * (len[1] - len[0]), WX_WARN, behind);
        return;
      }
    }
    if (!w.boon && M.time >= w.boonAt) {
      if (w.phase) w.boonAt = w.end + 30;
      else {
        const [kind, side] = pickBoon(M);
        startBoon(M, kind, side);
      }
    }
  }

  // ================================================================ geometry
  /** World x of the left edge of a cell. */
  function cellX(F, c) {
    return F.side === 0 ? c * C : WORLD_W - (c + 1) * C;
  }
  function roomRect(F, room) {
    const x = F.side === 0 ? room.c * C : WORLD_W - (room.c + room.w) * C;
    return { x, y: room.r * C, w: room.w * C, h: room.h * C };
  }
  function roomCentre(F, room) {
    const b = roomRect(F, room);
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  }
  function cellAt(F, x, y) {
    const r = Math.floor(y / C);
    const c = F.side === 0 ? Math.floor(x / C) : Math.floor((WORLD_W - x) / C);
    return { c, r };
  }
  function muzzle(F, room) {
    const x = F.side === 0 ? (room.c + room.w) * C : WORLD_W - (room.c + room.w) * C;
    return { x, y: (room.r + room.h / 2) * C };
  }
  /** World position of a crew member's feet. */
  function crewPos(F, cr) {
    return { x: F.side === 0 ? cr.x * C : WORLD_W - cr.x * C, y: cr.y * C };
  }

  // ================================================================ combat
  const TARGET_WEIGHT = { railgun: 15, lance: 14, arc: 10, emp: 9, incendiary: 6, breaker: 13, buster: 13, howitzer: 12, missile: 11, cluster: 11, twincannon: 9, autocannon: 8, mortar: 7, heavyflak: 8, pointdef: 5, shieldproj: 9, sentry: 8, mesh: 2, drone: 5, sickbay: 2, yard: 2, magazine: 6, seismic: 2, battery: 4, reclaimer: 4, refinery: 5, flak: 7, core: 6, lab: 5, condenser: 4, foundry: 4, grapple: 3, plate: 1 };
  const DECOY_FADE = 4; // a decoy's pull falls by this for every one its owner has lost...
  const DECOY_FLOOR = 3; // ...to an ordinary room's
  /** How much a gun that picks its own mark (and a raider choosing a room) wants this room: its table weight, or a decoy's pull less what its owner has lost. */
  function targetWeight(owner, room, dflt) {
    const decoy = ROOMS[room.type].decoy;
    if (decoy) return Math.max(DECOY_FLOOR, decoy - DECOY_FADE * (owner.stats.beaconsLost || 0));
    return TARGET_WEIGHT[room.type] || dflt;
  }
  /**
   * Cells shells can fly through: the chasm and sky, plus dug-out or blasted cells joined to them.
   * Cached until the hold changes.
   */
  function reachSet(F) {
    if (F.reach && F.reachVer === F.ver) return F.reach;
    F.reachVer = F.ver;
    const out = F.reach || (F.reach = new Uint8Array(N));
    const q = F.reachQ || (F.reachQ = new Int32Array(N));
    out.fill(0);
    let qh = 0;
    let qt = 0;
    for (let i = 0; i < N; i++) {
      const k = F.kind[i];
      if ((k === AIR || k === VOID) && !F.roomAt[i]) {
        out[i] = 1;
        q[qt++] = i;
      }
    }
    while (qh < qt) {
      const i = q[qh++];
      const c = i % GW;
      const near = [c > 0 ? i - 1 : -1, c < GW - 1 ? i + 1 : -1, i >= GW ? i - GW : -1, i < N - GW ? i + GW : -1];
      for (const j of near) {
        if (j < 0 || out[j] || F.kind[j] !== OPEN || F.roomAt[j]) continue;
        out[j] = 1;
        q[qt++] = j;
      }
    }
    return out;
  }
  /** Can a shell reach this room's wall? Open air beside it, or a blasted way in. */
  function exposedRoom(F, room) {
    const reach = reachSet(F);
    for (const [x, y] of around(room.c, room.r, room.w, room.h)) {
      if (inGrid(x, y) ? reach[idx(x, y)] : isAir(F, x, y)) return true;
    }
    return false;
  }
  /** The rock cell to shoot to get at a buried room: the frontier cell nearest to it. -1 if none. */
  function breachCell(F, room) {
    const reach = reachSet(F);
    const cx = room.c + room.w / 2;
    const cy = room.r + room.h / 2;
    let best = -1;
    let bd = Infinity;
    for (let i = 0; i < N; i++) {
      if (!isRockK(F.kind[i]) || F.roomAt[i]) continue;
      const c = i % GW;
      const r = (i / GW) | 0;
      if (!((c > 0 && reach[i - 1]) || (c < GW - 1 && reach[i + 1]) || (r > 0 && reach[i - GW]) || (r < GH - 1 && reach[i + GW]))) continue;
      const d = Math.hypot(c + 0.5 - cx, (r + 0.5 - cy) * 1.5); // shells come across the chasm, not down from above
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }
  function pickAuto(M, F) {
    const foe = M.sides[1 - F.side];
    const jitter = F.ai ? F.ai.jitter : 0;
    let best = null;
    for (const room of foe.rooms) {
      let w = targetWeight(foe, room, 3);
      if (room.type === 'core' && room.hp < ROOMS.core.hp * 0.4) w = 13;
      if (!exposedRoom(foe, room)) {
        if (room.type === 'core') {
          // The core is buried: blast the rock between, harder the longer the siege drags on.
          const cell = breachCell(foe, room);
          if (cell >= 0) {
            const wb = w + Math.min(5, Math.max(0, M.time - M.warAt) / 300) + rand(M) * jitter;
            if (!best || wb > best.w) best = { cell, w: wb };
          }
          continue;
        }
        w *= 0.3;
      }
      w += (1 - room.hp / ROOMS[room.type].hp) * 2 + rand(M) * jitter;
      if (!best || w > best.w) best = { room: room.id, w };
    }
    return best || { room: 0, w: 0 };
  }
  function resolveTarget(M, F, room) {
    const foe = M.sides[1 - F.side];
    const t = room.target;
    if (t) {
      if (t.room) {
        const o = foe.byId.get(t.room);
        if (o) return roomCentre(foe, o);
        room.target = null;
      } else if (inGrid(t.c, t.r) && solidAt(foe, t.c, t.r)) {
        return { x: cellX(foe, t.c) + C / 2, y: t.r * C + C / 2 };
      } else room.target = null;
    }
    const seek = ROOMS[room.type].seek;
    if (seek) {
      // A gun that picks its own mark (an arc grounds out in the rock a breach shot aims at): the best exposed room.
      let o = room.seekTgt ? foe.byId.get(room.seekTgt) : null;
      if (!o || !(M.time < room.seekT)) {
        o = pickSeek(M, F, room, seek);
        room.seekTgt = o ? o.id : 0;
        room.seekT = M.time + 4;
      }
      return o ? roomCentre(foe, o) : null;
    }
    const stale = F.autoCell >= 0 ? !isRockK(foe.kind[F.autoCell]) : !foe.byId.get(F.autoTgt);
    if (stale || M.time >= F.autoT) {
      const pick = pickAuto(M, F);
      F.autoTgt = pick.room || 0;
      F.autoCell = pick.cell != null ? pick.cell : -1;
      F.autoT = M.time + 4;
    }
    if (F.autoCell >= 0) return { x: cellX(foe, colOf(F.autoCell)) + C / 2, y: rowOf(F.autoCell) * C + C / 2 };
    const o = foe.byId.get(F.autoTgt);
    return o ? roomCentre(foe, o) : null;
  }

  /** Stun and fire on a hold's rooms: the timers run down, and a burning room takes damage until it is put out. */
  function conditions(M, F, dt) {
    let hot = null;
    for (const room of F.rooms) if (room.stun > 0 || room.stunImm > 0 || room.burn > 0) (hot = hot || []).push(room);
    if (!hot) return;
    const foe = M.sides[1 - F.side];
    for (const room of hot) {
      if (room.stun > 0) {
        room.stun -= dt;
        if (room.stun <= 0) {
          room.stun = 0;
          room.stunImm = room.stunLen; // as long again before another takes hold
        }
      } else if (room.stunImm > 0) {
        room.stunImm -= dt;
        if (room.stunImm <= 0) {
          room.stunImm = 0;
          room.stunLen = 0;
        }
      }
      if (room.burn > 0) {
        const cells = new Set(footprint(room.type, room.c, room.r));
        let tended = false;
        for (const cr of F.crew) if (cells.has(cr.at)) tended = true;
        const d = BURN.dps * dt;
        room.hp -= d;
        foe.stats.dealt += d;
        hurtCrewAt(M, F, cells, d * BURN.crew);
        room.burn = Math.max(0, room.burn - dt * (tended ? 2 : 1));
        if (room.hp <= 0) destroyRoom(M, F, room, 'fire');
      }
    }
  }
  /**
   * Stop a room for `T` seconds. It keeps its crew but makes no power and does no work. While it is stopped, and for as long
   * again afterwards, only a longer stun takes hold: two pods cannot keep a room down for good. The core is shielded.
   */
  function stunRoom(room, T) {
    if (!room.built || room.type === 'core') return false;
    if ((room.stun > 0 || room.stunImm > 0) && T <= room.stunLen) return false;
    room.stun = T;
    room.stunImm = 0;
    room.stunLen = T;
    return true;
  }
  function igniteRoom(room, T) {
    // The core is shielded from a stun and from fire alike: fire ignores armour and a shell that lands on the rock over a buried core
    // would otherwise burn it through its cover.
    if (!room.built || room.type === 'core') return false;
    room.burn = Math.max(room.burn, T);
    return true;
  }
  /** The rooms in the square of `R` cells round (c, r) of hold `foe`, each once. */
  function roomsNear(foe, c, r, R) {
    const seen = new Set();
    const out = [];
    for (let dr = -R; dr <= R; dr++) {
      for (let dc = -R; dc <= R; dc++) {
        const rid = roomOn(foe, c + dc, r + dr);
        if (!rid || seen.has(rid)) continue;
        seen.add(rid);
        const o = foe.byId.get(rid);
        if (o) out.push(o);
      }
    }
    return out;
  }
  // ================================================================ shields
  /** A hold's projectors charge, hold and break; `F.shields` lists the ones with a charge this step. */
  /** Built, switched-on sentry guns in hold F. */
  function sentryCount(F) {
    let n = 0;
    for (const room of F.rooms) if (room.built && room.enabled && ROOMS[room.type].sentry) n++;
    return n;
  }
  /**
   * Sentry guns: each shoots the nearest raider it can walk to within its range, once every `cool` seconds, with no crew.
   * They run on `eff` like every room: stopped, switched off or short of power, they slow down or go quiet. A raider still digging in is not reachable.
   */
  function sentryStep(M, F, dt) {
    for (const room of F.rooms) {
      const sp = ROOMS[room.type].sentry;
      if (!sp || !room.built) continue;
      room.timer = Math.max(0, room.timer - dt * room.eff); // the cooldown runs whether or not a raider is about
      if (!F.raid.length || room.eff <= 0 || room.timer > 0 || !room.stands || !room.stands.length) continue;
      const f = field(F, room.stands[0]);
      let best = null;
      for (const rd of F.raid) {
        if (rd.mode !== 'walk') continue;
        const d = f.dist[rd.at]; // -1 off the walkways, so a raider that is falling or unreachable drops out below
        if (d < 0 || d > sp.range) continue;
        if (!best || d < best.d || (d === best.d && (rd.hp < best.rd.hp || (rd.hp === best.rd.hp && rd.id < best.rd.id)))) best = { rd, d };
      }
      if (!best) continue;
      room.timer = sp.cool;
      best.rd.hp -= sp.hit;
      M.events.push({ t: 'sentry', side: F.side, id: room.id, x1: room.c + room.w / 2, y1: room.r + room.h / 2, x2: best.rd.x, y2: best.rd.y - 0.5 });
      if (best.rd.hp <= 0) killRaider(M, F, best.rd);
    }
  }
  /**
   * Drone bays: each mends the most damaged room within its range (lowest share of its health; the lowest id on a tie, as rooms are listed in id order),
   * slower than one crew member, paying REPAIR_COST alloy an HP out of the stores. A room a crew member has claimed to
   * mend is left alone, so the two never work one room at once. Rock, beams and ladders are not rooms: no drone touches them.
   */
  /** Cells between two rooms' footprints, the longer of the two gaps: 1 when they touch. */
  function roomDist(a, b) {
    const dx = Math.max(a.c - (b.c + b.w - 1), 0, b.c - (a.c + a.w - 1));
    const dy = Math.max(a.r - (b.r + b.h - 1), 0, b.r - (a.r + a.h - 1));
    return Math.max(dx, dy);
  }
  /** A working magazine in reach of this gun with a round of `it` on its shelf: the gun's own hauling request waits for it. */
  function fedBy(mags, gun, it) {
    for (const m of mags) if ((m.inv[it] || 0) >= 1 && roomDist(m, gun) <= ROOMS[m.type].feed.range) return m;
    return null;
  }
  /** What a working magazine would load next: the emptiest gun in reach (lowest id on a tie) that has room for one more of something the shelf holds. */
  function feedPick(F, room, fd) {
    let reach = 0;
    let need = 0;
    let best = null;
    for (const g of F.rooms) {
      const gs = ROOMS[g.type];
      if (!g.built || !gs.mag || roomDist(room, g) > fd.range) continue;
      reach++;
      for (const it in gs.mag) {
        if ((g.inv[it] || 0) + 1 > gs.mag[it]) continue;
        need++;
        if ((room.inv[it] || 0) < 1) continue;
        const frac = (g.inv[it] || 0) / gs.mag[it];
        if (!best || frac < best.frac) best = { g, it, frac };
      }
    }
    return { best, why: !reach ? 'none' : best ? '' : need ? 'empty' : 'full' };
  }
  /** Magazines load the guns in reach a whole round at a time, at their feed rate scaled by power: the gun's shelf is filled with no hauler. */
  function magazineStep(F, dt) {
    for (const room of F.rooms) {
      const fd = ROOMS[room.type].feed;
      if (!fd || !room.built) continue;
      room.feed = Math.max(0, room.feed - dt);
      if (room.eff <= 0) {
        room.fa = 0;
        room.feedWhy = 'off';
        continue;
      }
      room.fa += fd.rate * room.eff * dt;
      for (;;) {
        const pick = feedPick(F, room, fd);
        room.feedWhy = pick.why;
        if (!pick.best) {
          room.fa = Math.min(room.fa, 1); // an idle belt banks at most a round
          break;
        }
        if (room.fa < 1) break;
        const { g, it } = pick.best;
        room.inv[it] -= 1;
        g.inv[it] = (g.inv[it] || 0) + 1;
        room.fa -= 1;
        room.feed = 0.6;
      }
    }
  }
  function droneStep(M, F, dt) {
    const free = lullOn(M); // the weather holds the guns: repairs cost nothing
    for (const room of F.rooms) {
      const dr = ROOMS[room.type].drone;
      if (!dr || !room.built) continue;
      room.mend = 0;
      room.mendWhy = 'nothing';
      if (room.eff <= 0) continue;
      const keep = !free && (F.totals.alloy || 0) < REPAIR_KEEP + 1; // stocks this low pay for the core alone
      let best = null;
      let kept = false;
      for (const o of F.rooms) {
        const max = ROOMS[o.type].hp;
        if (!o.built || o.hp >= max || F.claims.has(`r${o.id}`)) continue;
        const dx = Math.max(room.c - (o.c + o.w - 1), 0, o.c - (room.c + room.w - 1));
        const dy = Math.max(room.r - (o.r + o.h - 1), 0, o.r - (room.r + room.h - 1));
        if (Math.max(dx, dy) > dr.range) continue;
        if (keep && o.type !== 'core') {
          kept = true;
          continue;
        }
        const frac = o.hp / max;
        if (!best || frac < best.frac) best = { o, frac, max }; // rooms come in id order, so a tie goes to the lowest id
      }
      if (!best) {
        if (kept) room.mendWhy = 'keep';
        continue;
      }
      const amt = Math.min(best.max - best.o.hp, dr.rate * room.eff * dt);
      if (!free && !spend(F, { alloy: amt * REPAIR_COST })) {
        room.mendWhy = 'alloy';
        continue;
      }
      best.o.hp += amt;
      room.mend = best.o.id;
      room.mendWhy = '';
    }
  }
  function shieldStep(M, F, dt) {
    let up = null;
    for (const room of F.rooms) {
      const sh = ROOMS[room.type].shield;
      if (!sh || !room.built) continue;
      if (room.shDown > 0) room.shDown = Math.max(0, room.shDown - dt);
      if (room.shDown > 0) room.shield = 0; // broken: nothing to hold, and the restart is from empty
      else if (room.shDelay > 0) room.shDelay = Math.max(0, room.shDelay - dt);
      else room.shield += sh.regen * dt;
      room.shield = Math.min(room.shield, sh.cap * room.eff); // what it can hold follows power and crew: a stopped, unmanned or unpowered projector (eff 0) holds nothing
      if (room.shield > 0) (up = up || []).push(room);
    }
    F.shields = up;
  }
  /** The projector that covers `room` (its centre within the field's radius): the one with the most charge, the lowest id on a tie. */
  function shieldFor(foe, room) {
    const up = foe.shields;
    if (!up) return null;
    const cx = room.c + room.w / 2;
    const cy = room.r + room.h / 2;
    let best = null;
    for (const p of up) {
      if (p.shield <= 0) continue;
      if (Math.hypot(p.c + p.w / 2 - cx, p.r + p.h / 2 - cy) > ROOMS[p.type].shield.r) continue;
      if (!best || p.shield > best.shield || (p.shield === best.shield && p.id < best.id)) best = p;
    }
    return best;
  }
  /** Take `used` off a projector's charge. Empty means broken: it drops for a while. */
  function shieldDrain(M, foe, p, used) {
    p.shield -= used;
    p.soaked += used;
    p.shDelay = ROOMS[p.type].shield.delay;
    p.shHit = M.time;
    if (p.shield <= 0) {
      p.shield = 0;
      p.shDelay = 0; // the pause below is the whole penalty: it restarts the moment it is back
      p.shDown = ROOMS[p.type].shield.down;
      M.events.push({ t: 'shieldDown', side: foe.side, id: p.id });
    }
  }
  /** A hit of `dmg` on `room`: the covering field soaks what it can, and what is left comes back. */
  function shieldSoak(M, foe, room, dmg) {
    const p = shieldFor(foe, room);
    if (!p) return dmg;
    const used = Math.min(p.shield, dmg);
    shieldDrain(M, foe, p, used);
    return dmg - used;
  }
  /** A pulse or a fire shell lands among `rooms`: the ones under a field are spared, and each field pays `cost(p)` once. Returns the spared set. */
  function shieldBlocks(M, foe, rooms, cost) {
    const spared = new Set();
    if (!foe.shields) return spared;
    const pays = new Set();
    for (const o of rooms) {
      const p = shieldFor(foe, o);
      if (!p) continue;
      spared.add(o);
      pays.add(p);
    }
    for (const p of [...pays].sort((a, b) => a.id - b.id)) shieldDrain(M, foe, p, Math.min(p.shield, cost(ROOMS[p.type].shield)));
    return spared;
  }
  /** A shot's damage to one cell of hold `foe`: a room under a field has the field take it first. (Raiders and a cave-in go straight to damageCell.) */
  function hitCell(M, F, foe, c, r, dmg, rockMul, pierce, bare) {
    if (foe.shields && inGrid(c, r)) {
      const rid = foe.roomAt[idx(c, r)];
      const room = rid && foe.byId.get(rid);
      if (room) {
        dmg = shieldSoak(M, foe, room, dmg);
        if (dmg <= 0) return true; // all soaked: the shot struck, nothing came through
      }
    }
    return damageCell(M, F, foe, c, r, dmg, rockMul, pierce, bare);
  }

  /** An EMP lands: every room near it stops, through rock. */
  function pulse(M, foe, hit, p) {
    let n = 0;
    const rooms = roomsNear(foe, hit.c, hit.r, p.stun.r);
    const spared = shieldBlocks(M, foe, rooms, (sh) => sh.pulse);
    for (const o of rooms) if (!spared.has(o) && stunRoom(o, p.stun.t)) n++;
    M.events.push({ t: 'pulse', side: foe.side, x: p.x, y: p.y, r: p.stun.r * C, n });
  }
  /** A fire shell lands: the room it hit and the rooms round it catch. */
  function ignite(M, foe, hit, p) {
    let n = 0;
    const rooms = roomsNear(foe, hit.c, hit.r, p.radius || 1);
    const spared = shieldBlocks(M, foe, rooms, (sh) => sh.fire);
    for (const o of rooms) if (!spared.has(o) && igniteRoom(o, p.burn)) n++;
    M.events.push({ t: 'ignite', side: foe.side, x: p.x, y: p.y, n });
  }
  /** An arc strikes `room`: it and the nearest rooms to it, in the hold's own cells, take armour-ignoring damage and stop. */
  function arcChain(M, F, foe, room, s) {
    const A = s.arc;
    const cx = room.c + room.w / 2;
    const cy = room.r + room.h / 2;
    const from = roomCentre(foe, room);
    const near = [];
    for (const o of foe.rooms) {
      if (o === room || !o.built) continue;
      const d = Math.hypot(o.c + o.w / 2 - cx, o.r + o.h / 2 - cy);
      if (d <= A.jump) near.push({ o, d });
    }
    near.sort((a, b) => a.d - b.d || a.o.id - b.o.id);
    if (!shieldFor(foe, room)) stunRoom(room, A.stun); // a room under a field that still holds is not stopped
    for (const { o } of near.slice(0, A.chain)) {
      const d = shieldSoak(M, foe, o, s.dmg * A.mul);
      if (d > 0) {
        o.hp -= d;
        F.stats.dealt += d;
        o.hit = M.time;
        hurtCrewAt(M, foe, new Set(footprint(o.type, o.c, o.r)), d * 0.5);
      }
      if (!shieldFor(foe, o)) stunRoom(o, A.stun);
      const to = roomCentre(foe, o);
      M.beams.push({ side: F.side, x1: from.x, y1: from.y, x2: to.x, y2: to.y, t: 0.35, arc: true });
      if (o.hp <= 0) destroyRoom(M, foe, o, 'shot');
    }
  }
  /** The first solid cell a straight line from `from` to `to` meets in hold `foe`, or -1 if it leaves the hold first. */
  function firstSolid(foe, from, to) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    for (let d = 0; d < len + 400; d += 8) {
      const { c, r } = cellAt(foe, from.x + ux * d, from.y + uy * d);
      if (!inGrid(c, r)) {
        if ((c < 0 && r >= SKY) || (r >= GH && c < foe.face[ROCK - 1])) return -1;
        continue;
      }
      if (solidAt(foe, c, r)) return idx(c, r);
    }
    return -1;
  }
  /**
   * The best room of the foe for a gun that picks its own mark. 'exposed': any exposed room, by the usual weights. 'line': one the
   * gun has a clear beam to (an arc grounds out in rock). 'stun': generators and guns first.
   */
  function pickSeek(M, F, gun, mode) {
    const foe = M.sides[1 - F.side];
    const m = mode === 'line' ? muzzle(F, gun) : null;
    let best = null;
    for (const o of foe.rooms) {
      if (!o.built || !exposedRoom(foe, o)) continue;
      if (m) {
        const i = firstSolid(foe, m, roomCentre(foe, o));
        if (i < 0 || foe.roomAt[i] !== o.id) continue;
      }
      const sp = ROOMS[o.type];
      let w = targetWeight(foe, o, 3);
      if (mode === 'stun') w = (sp.gen ? 12 : 0) + (sp.cat === 'weapons' ? 9 : 0) + w * 0.3;
      w += (1 - o.hp / sp.hp) * 2;
      if (!best || w > best.w || (w === best.w && o.id < best.o.id)) best = { o, w };
    }
    return best && best.o;
  }

  function weapons(M, F, dt) {
    for (const room of F.rooms) {
      const s = ROOMS[room.type];
      if (s.cat !== 'weapons') continue;
      if (!room.enabled) {
        room.status = 'off';
        continue;
      }
      if (room.stun > 0) {
        room.status = 'stunned';
        continue;
      }
      if (room.staff <= 0) {
        room.status = quietLeft(M) > 45 ? 'ceasefire' : 'no crew';
        continue;
      }
      if (!s.indirect && !canSee(F, room)) {
        room.status = 'blocked';
        continue;
      }
      const tgt = resolveTarget(M, F, room);
      if (!tgt) {
        room.status = 'no target';
        continue;
      }
      room.aimX = tgt.x;
      room.aimY = tgt.y;
      room.timer = Math.min(s.reload, room.timer + dt * room.eff * (F.easing ? EASE_FIRE : 1));
      if (gunsSilent(M)) {
        room.status = 'ceasefire';
        continue;
      }
      if (room.salvo > 0) {
        room.salvoT -= dt;
        if (room.salvoT <= 0) {
          if (!takeAmmo(room, s)) room.salvo = 0;
          else {
            fire(M, F, room, s, tgt);
            room.salvo--;
            room.salvoT = 0.3;
          }
        }
        room.status = 'firing';
        continue;
      }
      if (room.eff <= 0) {
        room.status = 'no power';
        continue;
      }
      if (room.timer < s.reload) {
        room.status = s.shot === 'beam' ? 'charging' : 'reloading';
        continue;
      }
      if (!takeAmmo(room, s)) {
        room.status = 'no ammo';
        continue;
      }
      room.timer = 0;
      room.status = 'firing';
      fire(M, F, room, s, tgt);
      if (s.salvo) {
        room.salvo = s.salvo - 1;
        room.salvoT = 0.3;
      }
    }
  }
  function takeAmmo(room, s) {
    if (!s.ammo) return true;
    for (const k in s.ammo) if ((room.inv[k] || 0) < s.ammo[k]) return false;
    for (const k in s.ammo) {
      room.inv[k] -= s.ammo[k];
      room.spent = room.spent || {};
    }
    return true;
  }
  function fire(M, F, room, s, tgt) {
    const m = muzzle(F, room);
    const dist = Math.hypot(tgt.x - m.x, tgt.y - m.y);
    const sigma = s.spread * dist * F.aimMul;
    const tx = tgt.x + gauss(M) * sigma;
    const ty = tgt.y + gauss(M) * sigma * 0.7;
    room.fired = M.time;
    F.stats.shots++;
    M.events.push({ t: 'fire', side: F.side, id: room.id, kind: s.shot, x: m.x, y: m.y });
    const foe = M.sides[1 - F.side];
    if (s.shot === 'beam') {
      beam(M, F, foe, m, { x: tx, y: ty }, s);
      return;
    }
    const p = { id: M.nextShot++, side: F.side, kind: s.shot, x: m.x, y: m.y, tx, ty, dmg: s.dmg, splash: s.splash || 0, radius: s.radius || 1, rockMul: s.rockMul || 1, pen: s.pen || 1, depth: s.depth || 0, stun: s.stun || null, burn: s.burn || 0, t: 0 };
    if (s.shot === 'cluster') {
      const T = dist / s.speed;
      p.vx = (tx - m.x) / T;
      p.vy = (ty - m.y) / T - 0.5 * GRAV * T;
      p.life = T * 2 + 4;
      p.split = { at: T * 0.8, T, n: s.bomblets, scatter: s.scatter };
    } else if (s.shot === 'missile') {
      const dir = F.side === 0 ? 1 : -1;
      p.vx = dir * 160;
      p.vy = -300;
      p.speed = s.speed;
      p.life = dist / s.speed + 8;
    } else {
      const T = dist / s.speed;
      p.vx = (tx - m.x) / T;
      p.vy = (ty - m.y) / T - 0.5 * GRAV * T;
      p.life = T * 2 + 4;
    }
    M.shots.push(p);
  }
  function beam(M, F, foe, from, to, s) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy);
    const ux = dx / len;
    const uy = dy / len;
    let hits = 0;
    let last = null;
    let struck = null;
    let end = { x: from.x + ux * (len + 400), y: from.y + uy * (len + 400) };
    for (let d = 0; d < len + 400; d += 8) {
      const x = from.x + ux * d;
      const y = from.y + uy * d;
      const { c, r } = cellAt(foe, x, y);
      if (!inGrid(c, r)) {
        if ((c < 0 && r >= SKY) || (r >= GH && c < foe.face[ROCK - 1])) {
          end = { x, y };
          break;
        }
        continue;
      }
      const key = idx(c, r);
      if (key === last || !solidAt(foe, c, r)) continue;
      last = key;
      if (hits === 0 && s.arc && foe.roomAt[key]) struck = foe.byId.get(foe.roomAt[key]);
      hitCell(M, F, foe, c, r, s.dmg * Math.pow(s.fall || 0.7, hits), s.rockMul || 1, s.pierce, !!s.arc);
      hits++;
      if (hits >= s.pen) {
        end = { x, y };
        break;
      }
    }
    M.beams.push({ side: F.side, x1: from.x, y1: from.y, x2: end.x, y2: end.y, t: 0.5, rail: !!s.pierce, arc: !!s.arc });
    if (hits) F.stats.hits++;
    if (struck) arcChain(M, F, foe, struck, s);
  }

  /** Damage one cell of hold `foe`: a room, rock (through its reinforcement) or, for open cells, its fixture and crew. */
  function damageCell(M, F, foe, c, r, dmg, rockMul, pierce, bare) {
    if (!inGrid(c, r)) return false;
    const i = idx(c, r);
    const rid = foe.roomAt[i];
    if (rid) {
      const room = foe.byId.get(rid);
      const a = pierce || bare ? 0 : ROOMS[room.type].armour || 0; // a rail slug also ignores rock reinforcement; an arc only the room's plate
      const cap = ROOMS[room.type].cap; // a reactive plate: no single hit takes more than this, armour-piercing or not
      const d = Math.min(Math.max(dmg * 0.15, dmg - a), cap || Infinity);
      room.hp -= d;
      F.stats.dealt += d;
      room.hit = M.time;
      hurtCrewAt(M, foe, new Set([i]), dmg * 0.5);
      if (room.hp <= 0) destroyRoom(M, foe, room, 'shot');
      return true;
    }
    const k = foe.kind[i];
    if (isRockK(k)) {
      let d = dmg * rockMul;
      if (foe.reinf[i] > 0 && !pierce) {
        const a = reinfArmour(foe);
        const soak = Math.max(d * 0.15, d - a);
        foe.reinf[i] -= soak;
        F.stats.dealt += soak;
        if (foe.reinf[i] > 0) return true;
        d = -foe.reinf[i];
        foe.reinf[i] = 0;
        touch(foe);
      }
      foe.rockHp[i] -= d;
      if (foe.rockHp[i] <= 0) dropLoose(M, foe, () => breakRock(M, foe, i, 'shot'));
      return true;
    }
    if (k === OPEN || k === AIR) {
      if (foe.fix[i]) {
        foe.fixHp[i] -= dmg * (rockMul > 1 ? rockMul * 0.6 : 1);
        if (foe.fixHp[i] <= 0) loseFix(M, foe, i);
      }
      hurtCrewAt(M, foe, new Set([i]), dmg * 0.8);
    }
    return false;
  }
  /** A ladder or beam is shot or crushed away. A blueprint goes down to put it back. */
  function loseFix(M, F, i) {
    const type = F.fix[i] === LADDER ? 'ladder' : 'beam';
    setFix(F, i, 0);
    M.events.push({ t: 'fixLost', side: F.side, type, c: colOf(i), r: rowOf(i) });
    if (F.kind[i] === OPEN || F.kind[i] === AIR) placePlan(M, F, type, colOf(i), rowOf(i), { rebuild: true, first: type === 'beam' });
  }
  function destroyRoom(M, F, room, why) {
    const cells = new Set(footprint(room.type, room.c, room.r));
    hurtCrewAt(M, F, cells, 999);
    removeRoom(F, room);
    F.stats.lost++;
    if (ROOMS[room.type].decoy) F.stats.beaconsLost = (F.stats.beaconsLost || 0) + 1;
    M.events.push({ t: 'destroyed', side: F.side, type: room.type, id: room.id, rect: roomRect(F, room), why });
    if (room.type === 'core' && !M.over) {
      M.over = true;
      M.winner = 1 - F.side;
      M.events.push({ t: 'over', winner: M.winner });
    }
  }

  function hitTest(foe, x, y) {
    const { c, r } = cellAt(foe, x, y);
    if (r < 0) return null;
    if (c < 0) return r >= SKY ? { bed: true } : null;
    if (c >= GW) return null;
    if (r >= GH) return c < foe.face[ROCK - 1] ? { bed: true } : null;
    return solidAt(foe, c, r) ? { c, r } : null;
  }
  function shots(M, dt) {
    for (let i = M.shots.length - 1; i >= 0; i--) {
      const p = M.shots[i];
      const foe = M.sides[1 - p.side];
      p.t += dt;
      let gone = false;
      for (let k = 0; k < 2 && !gone; k++) {
        const h = dt / 2;
        if (p.split && p.t >= p.split.at) {
          burst(M, p);
          gone = true;
          break;
        }
        if (p.kind === 'missile') steer(p, h);
        else p.vy += GRAV * h;
        p.x += p.vx * h;
        p.y += p.vy * h;
        const hit = hitTest(foe, p.x, p.y);
        if (hit) {
          impact(M, p, foe, hit);
          gone = true;
        }
      }
      if (!gone && (p.y > BOTTOM_Y + 900 || p.t > p.life)) {
        M.events.push({ t: 'lost', side: p.side, x: p.x, y: p.y });
        gone = true;
      }
      if (gone) M.shots.splice(i, 1);
    }
  }
  /** A cluster round bursts: its bomblets fall on a scatter around where it was aimed. */
  function burst(M, p) {
    const T2 = Math.max(0.3, p.split.T - p.t);
    for (let k = 0; k < p.split.n; k++) {
      const bx = p.tx + (rand(M) - 0.5) * 2 * p.split.scatter;
      const by = p.ty + (rand(M) - 0.5) * 1.4 * p.split.scatter;
      M.shots.push({ id: M.nextShot++, side: p.side, kind: 'shell', bomblet: true, x: p.x, y: p.y, tx: bx, ty: by, dmg: p.dmg, splash: p.splash, radius: 1, rockMul: 1, pen: 1, depth: 0, t: 0, vx: (bx - p.x) / T2, vy: (by - p.y) / T2 - 0.5 * GRAV * T2, life: T2 * 2 + 3 });
    }
    M.events.push({ t: 'split', side: p.side, x: p.x, y: p.y, n: p.split.n });
  }
  /** A bunker buster burrows along its line of flight: through up to `depth` cells of rock, stopping at a room or an open hall. */
  function burrow(M, F, foe, p, hit) {
    const sp = Math.hypot(p.vx, p.vy) || 1;
    let last = idx(hit.c, hit.r);
    let end = { c: hit.c, r: hit.r };
    let n = 1;
    if (foe.roomAt[last]) return end;
    for (let d = 8; d < C * (p.depth + 3) && n < p.depth; d += 8) {
      const { c, r } = cellAt(foe, p.x + (p.vx / sp) * d, p.y + (p.vy / sp) * d);
      if (!inGrid(c, r)) break;
      const i = idx(c, r);
      if (i === last) continue;
      last = i;
      if (!solidAt(foe, c, r)) break; // an open hall: it goes off there
      end = { c, r };
      n++;
      if (foe.roomAt[i]) break; // a room stops it
      damageCell(M, F, foe, c, r, p.dmg * 0.25, p.rockMul); // the bore it leaves behind: rock only, so no field comes into it
    }
    return end;
  }
  function steer(p, h) {
    if (p.t < 0.7) {
      p.vy -= 60 * h;
      return;
    }
    const dx = p.tx - p.x;
    const dy = p.ty - p.y;
    const want = Math.atan2(dy, dx);
    const cur = Math.atan2(p.vy, p.vx);
    let d = want - cur;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    const turn = Math.max(-2.4 * h, Math.min(2.4 * h, d));
    const sp = Math.min(p.speed, Math.hypot(p.vx, p.vy) + 260 * h);
    p.vx = Math.cos(cur + turn) * sp;
    p.vy = Math.sin(cur + turn) * sp;
  }
  function impact(M, p, foe, hit) {
    const F = M.sides[p.side];
    M.events.push({ t: 'hit', side: foe.side, x: p.x, y: p.y, kind: p.kind, bed: !!hit.bed });
    if (hit.bed) return;
    F.stats.hits++;
    if (p.depth) hit = burrow(M, F, foe, p, hit);
    hitCell(M, F, foe, hit.c, hit.r, p.dmg, p.rockMul);
    if (p.stun) pulse(M, foe, hit, p);
    if (p.burn) ignite(M, foe, hit, p);
    if (p.splash) {
      const seen = new Set([foe.roomAt[idx(hit.c, hit.r)]]);
      const R = p.radius || 1;
      for (let dr = -R; dr <= R; dr++) {
        for (let dc = -R; dc <= R; dc++) {
          if (!dc && !dr) continue;
          const x = hit.c + dc;
          const y = hit.r + dr;
          if (!inGrid(x, y)) continue;
          const rid = roomOn(foe, x, y);
          if (rid && seen.has(rid)) continue;
          if (rid) seen.add(rid);
          const far = Math.max(Math.abs(dc), Math.abs(dr));
          const k = far > 1 ? 0.5 : dc && dr ? 0.6 : 1;
          hitCell(M, F, foe, x, y, p.dmg * p.splash * k, p.rockMul);
        }
      }
    }
    if (p.pen > 1) {
      // Punch on through the next cells along the line of flight.
      const sp = Math.hypot(p.vx, p.vy) || 1;
      let last = idx(hit.c, hit.r);
      let n = 1;
      for (let d = 8; d < C * 3 && n < p.pen; d += 8) {
        const x = p.x + (p.vx / sp) * d;
        const y = p.y + (p.vy / sp) * d;
        const { c, r } = cellAt(foe, x, y);
        if (!inGrid(c, r) || idx(c, r) === last) continue;
        last = idx(c, r);
        if (hitCell(M, F, foe, c, r, p.dmg * Math.pow(0.6, n), p.rockMul)) n++;
      }
    }
  }

  const HARD_KINDS = new Set(['heavy', 'breaker', 'buster', 'cluster', 'emp', 'fire']); // rounds a flak shell finds harder to bring down
  /** The odds one flak round brings `p` (or a blimp) down: a gun's own multiplier on top of how hard the round is to hit. */
  function interceptChance(ic, p, blimp) {
    const base = blimp ? BLIMP.chance : p.kind === 'missile' ? 0.32 : HARD_KINDS.has(p.kind) ? 0.38 : 0.45;
    return Math.min(0.88, base * (ic.mul || 1));
  }
  function flak(M, F, dt) {
    for (const room of F.rooms) {
      const s = ROOMS[room.type];
      const ic = s.intercept;
      if (!ic) continue;
      if (room.eff <= 0 || !canSee(F, room)) {
        room.status = !room.built ? 'building' : room.staff > 0 ? 'blocked' : quietLeft(M) > 45 ? 'ceasefire' : 'no crew';
        continue;
      }
      if (lullOn(M)) {
        room.status = 'ceasefire';
        continue;
      }
      room.status = 'watching';
      room.timer -= dt * room.eff;
      if (room.timer > 0) continue;
      const m = muzzle(F, room);
      // The nearest rounds in reach that this gun can hit, up to a volley of them.
      const picks = [];
      for (const p of M.shots) {
        if (p.side === F.side || (ic.kinds && !ic.kinds.includes(p.bomblet ? 'bomblet' : p.kind))) continue;
        const d = Math.hypot(p.x - m.x, p.y - m.y);
        if (d < s.range) picks.push({ p, d });
      }
      picks.sort((a, b) => a.d - b.d);
      picks.length = Math.min(picks.length, ic.volley || 1);
      // Shells and missiles first: a blimp hanging in range is not a reason to let them through.
      if (!picks.length && ic.blimps) {
        let best = null;
        for (const b of M.blimps) {
          if (b.owner === F.side) continue;
          const d = Math.hypot(b.x - m.x, b.y - m.y);
          if (d < s.range && (!best || d < best.d)) best = { p: b, d, blimp: true };
        }
        if (best) picks.push(best);
      }
      if (!picks.length) continue;
      room.timer = s.cool;
      room.fired = M.time;
      for (const best of picks) {
        const hit = rand(M) < interceptChance(ic, best.p, best.blimp);
        M.events.push({ t: 'flak', side: F.side, id: room.id, x1: m.x, y1: m.y, x2: best.p.x, y2: best.p.y, hit });
        if (hit) {
          if (best.blimp) blimpHit(M, F, best.p, ic.hit);
          else {
            M.shots.splice(M.shots.indexOf(best.p), 1);
            F.stats.intercepts++;
          }
        }
      }
    }
  }

  // ================================================================ AI
  // The AI digs a tidy hold: a ladder shaft under the core, and galleries two cells high every
  // third row, propped by beams every five columns. Inside rooms sit on gallery floors. Rooms that
  // need the chasm are carved into the lip of rock left at the face end of each gallery.
  const LIP = 2;
  const galRow = (F, k) => F.gal0 + 3 * k;
  function galEnd(F, k) {
    const g = galRow(F, k);
    if (k === 0) return F.byId.get(F.coreId) ? F.byId.get(F.coreId).c - 1 : F.shaft + 3; // gallery 0 ends at the core
    return Math.min(F.face[g - SKY], F.face[g + 1 - SKY]) - 1 - LIP;
  }
  function newAi(D, F, doc) {
    const S = F.shaft;
    const gal = [];
    for (let k = 0; k < F.gals; k++) gal.push({ l: S, r: S, open: false });
    gal[0] = { l: Math.max(0, S - 3), r: S + 3, open: true };
    return { t: 1, think: D.think, snag: D.snag, react: D.react, jitter: D.jitter, seen: {}, skip: {}, late: 0, gal, exp: null, hist: [], doc: doc || null };
  }
  function aiPlan(M, F, type, c, r, opts) {
    if (!inGrid(c, r)) return false;
    const i = idx(c, r);
    if ((type === 'beam' ? F.beamAt : F.planAt)[i]) return true;
    if ((type === 'beam' && F.fix[i] === BEAM) || (type === 'ladder' && F.fix[i] === LADDER)) return true;
    return placePlan(M, F, type, c, r, opts).ok;
  }
  function aiMark(F, c, r, out) {
    if (!inGrid(c, r)) return;
    const i = idx(c, r);
    if (!isRockK(F.kind[i])) return;
    if (!F.planAt[i] && !F.beamAt[i]) setMark(F, c, r, true);
    if (out) out.push(i);
  }
  /** Dig gallery k from column a to b, with beams in the listed columns (bottom row first). */
  function aiDigSpan(M, F, k, a, b, beams) {
    const g = galRow(F, k);
    const cells = [];
    for (const x of beams) {
      aiPlan(M, F, 'beam', x, g + 1);
      aiPlan(M, F, 'beam', x, g);
    }
    for (let x = a; x <= b; x++) {
      if (x === F.shaft) continue;
      aiMark(F, x, g, cells);
      aiMark(F, x, g + 1, cells);
    }
    return cells;
  }
  function canOpen(F, k) {
    if (k <= 0 || k >= F.gals) return false;
    const gl = F.ai.gal;
    if (!gl[k - 1].open || gl[k].open) return false;
    // The shaft must be down to the gallery above.
    const above = idx(F.shaft, galRow(F, k - 1) + 1);
    return F.fix[above] === LADDER;
  }
  function aiOpen(M, F, k) {
    const g = galRow(F, k);
    const S = F.shaft;
    const E = galEnd(F, k);
    for (let r = galRow(F, k - 1) + 2; r <= g + 1; r++) aiPlan(M, F, 'ladder', S, r);
    if (E < S + 1) {
      // The face comes in too close here: just run the shaft on down through.
      F.ai.gal[k] = { l: S, r: S, open: true, shaft: true };
      return [idx(S, g), idx(S, g + 1)];
    }
    const a = Math.max(0, S - 3);
    const b = Math.min(E, S + 3);
    const cells = aiDigSpan(M, F, k, a, b, [S - 2, S + 2].filter((x) => x >= 0 && x <= E));
    F.ai.gal[k] = { l: a, r: b, open: true };
    return cells;
  }
  /** The next stretch of gallery k towards the face (dir 1) or into the land (dir -1). */
  function segment(F, k, dir) {
    const gl = F.ai.gal[k];
    const S = F.shaft;
    if (dir > 0) {
      const E = galEnd(F, k);
      if (gl.r >= E) return null;
      let b = S + 2;
      while (b <= gl.r) b += 5;
      const to = Math.min(b, E);
      return { a: gl.r + 1, b: to, beams: [to] };
    }
    if (gl.l <= 0) return null;
    let b = S - 2;
    while (b >= gl.l) b -= 5;
    const to = Math.max(b, 0);
    return { a: to, b: gl.l - 1, beams: b >= 0 ? [b] : [] };
  }
  function segVeins(F, k, seg) {
    const g = galRow(F, k);
    let ore = 0;
    let crystal = 0;
    for (let x = seg.a - 1; x <= seg.b + 1; x++) {
      for (let y = g - 1; y <= g + 2; y++) {
        if (!inGrid(x, y) || F.kind[idx(x, y)] !== STONE) continue;
        const v = F.vein[idx(x, y)];
        if (v === 1) ore++;
        else if (v === 2) crystal++;
      }
    }
    return { ore, crystal };
  }
  /** Dig more hold: stretch a gallery, or open the next one down. Returns the cells to dig, or null. */
  function aiExpand(M, F, face, wantCrystal) {
    const gl = F.ai.gal;
    let best = null;
    for (let k = 0; k < F.gals; k++) {
      if (!gl[k].open || gl[k].shaft) continue;
      for (const dir of face ? [1] : [-1, 1]) {
        const seg = segment(F, k, dir);
        if (!seg) continue;
        const v = segVeins(F, k, seg);
        let score = k * 2 + (dir > 0 && !face ? 1.5 : 0) - v.ore * 0.4 - (wantCrystal ? v.crystal * 2.5 : 0);
        if (!best || score < best.score) best = { k, dir, seg, score };
      }
    }
    let open = -1;
    for (let k = 1; k < F.gals; k++) {
      if (canOpen(F, k)) {
        open = k;
        break;
      }
    }
    if (open > 0 && (!best || best.score > open * 2 + 3)) return aiOpen(M, F, open);
    if (!best) return null;
    const cells = aiDigSpan(M, F, best.k, best.seg.a, best.seg.b, best.seg.beams);
    if (best.dir > 0) gl[best.k].r = best.seg.b;
    else gl[best.k].l = best.seg.a;
    return cells;
  }

  /** Prop up cracking ceilings and rock that can't safely be dug yet. */
  function aiShore(M, F, limit = 3) {
    let n = 0;
    for (let i = 0; i < N && n < limit; i++) {
      const weak = F.weak[i] && F.kind[i] === OPEN;
      if (!weak && !(F.unsafe && F.unsafe[i])) continue;
      const c = colOf(i);
      const r = rowOf(i);
      let near = false;
      for (const p of F.plans) if (p.type === 'beam' && p.r === r && Math.abs(p.c - c) <= 2) near = true;
      if (near) continue;
      for (const dc of [0, 1, -1, 2, -2]) {
        if (propUp(M, F, c + dc, r)) {
          n++;
          break;
        }
      }
    }
  }
  /** Beams from (c, r) down to the floor. */
  function propUp(M, F, c, r) {
    if (!inGrid(c, r)) return false;
    const rows = [];
    let y = r;
    const top = idx(c, r);
    if (isRockK(F.kind[top])) {
      if (!F.mark[top] || F.planAt[top] || F.beamAt[top]) return false;
      rows.push(r);
      y++;
    }
    for (; y < GH; y++) {
      const i = idx(c, y);
      if (isRockK(F.kind[i]) || F.fix[i] === BEAM) break;
      // A beam may stand behind a room; only ladders and other plans in the column are in the way.
      if (F.fix[i] === LADDER || F.beamAt[i] || (F.planAt[i] && !F.roomAt[i] && !roomPlanned(F, i)) || F.kind[i] !== OPEN) return false;
      rows.push(y);
      if (rows.length > 3) return false;
    }
    if (!rows.length) return false;
    // A prop in a pocket the crew cannot get to would never be built, and a dig waiting on it would stay unsafe. Ask the way
    // the task builder does: the foot of the column needs somewhere to stand (open upper rows are not floor, so no walk distance).
    if (!planStands(F, { type: 'beam', c, r: rows[rows.length - 1] }).length) return false;
    let ok = false;
    for (let k = rows.length - 1; k >= 0; k--) {
      if (!placePlan(M, F, 'beam', c, rows[k], { first: true }).ok) break;
      ok = true;
    }
    return ok;
  }
  /** Clear fallen rock out of the galleries. */
  /** Clear rubble out of the galleries, and bridge holes shot through their floors with ladders. */
  function aiRubble(M, F) {
    const gl = F.ai.gal;
    for (let k = 0; k < F.gals; k++) {
      if (!gl[k].open) continue;
      const g = galRow(F, k);
      for (let x = gl[k].l; x <= gl[k].r; x++) {
        for (const y of [g, g + 1]) {
          const i = idx(x, y);
          if (F.kind[i] === RUBBLE && !F.mark[i] && !F.planAt[i] && !F.beamAt[i]) setMark(F, x, y, true);
        }
      }
      // The walkway, out as far as the face rooms' access.
      const to = Math.min(GW - 1, Math.max(gl[k].r, galEnd(F, k) + LIP));
      for (let x = Math.max(0, gl[k].l); x <= to; x++) {
        const i = idx(x, g + 1);
        if (F.kind[i] !== OPEN || F.roomAt[i] || F.fix[i] || F.planAt[i] || F.beamAt[i] || F.node[i]) continue;
        // Only where it joins walkway on at least one side.
        if ((x > 0 && F.node[i - 1]) || (x < GW - 1 && F.node[i + 1])) aiPlan(M, F, 'ladder', x, g + 1);
      }
    }
  }

  /** Where a room of this type could go now, without digging more than its own cells. */
  function aiSlot(M, F, type, f) {
    const s = ROOMS[type];
    const S = F.shaft;
    const gl = F.ai.gal;
    let best = null;
    const consider = (c, r, extra, score, beams) => {
      if (best && score >= best.score) return;
      const chk = checkPlan(F, type, c, r);
      if (!chk.ok || chk.cells.length > 6) return;
      best = { c, r, extra, score, beams: beams || [] };
    };
    if (s.mount === 'face') {
      const land = F.landEdge;
      const weapon = s.cat === 'weapons' || !!s.intercept;
      // On the clifftop, beside the core.
      if (f.dist[idx(land - 1, SKY - 1)] >= 0) consider(land - s.w, SKY - s.h, [], weapon ? 1 : 4);
      for (let k = 0; k < F.gals; k++) {
        if (!gl[k].open || k === 0) continue; // gallery 0 ends at the core
        const E = galEnd(F, k);
        if (gl[k].r < E || f.dist[idx(E, galRow(F, k) + 1)] < 0) continue;
        const g = galRow(F, k);
        const lo = Math.min(F.face[g - SKY], F.face[g + 1 - SKY]);
        const c = s.h === 2 ? lo - s.w : F.face[g + 1 - SKY] - 1;
        const r = s.h === 2 ? g : g + 1;
        const extra = [];
        for (let x = E + 1; x < c; x++) extra.push([x, g + 1]);
        // A face room still on the drawing board is reached along the walkway out to it. A second room
        // may not be planned across that walkway, or the first (a condenser, say) is cut off behind it.
        const path = new Set();
        for (const p of F.plans) {
          if (isFix(p.type) || ROOMS[p.type].mount !== 'face' || (p.r !== g && p.r !== g + 1)) continue;
          for (let x = E + 1; x < p.c; x++) path.add(idx(x, g + 1));
        }
        // The same goes the other way round: a room whose walkway runs under a blueprint that is not built yet waits for it.
        if ([...footprint(type, c, r), ...extra.map(([x, y]) => idx(x, y))].some((i) => path.has(i) || (F.planAt[i] && !isFix(planById(F, F.planAt[i]).type)))) continue;
        // A beam at the gallery's end holds up the rock over the room.
        const beams = F.fix[idx(E, g + 1)] === BEAM ? [] : [[E, g + 1], [E, g]];
        consider(c, r, extra, k * 1.5 + (weapon ? 0 : 2), beams);
      }
      return best;
    }
    if (s.mount === 'clad') return null;
    const core = F.byId.get(F.coreId);
    // Wire goes under the column a raider would dig down, in the hall its first strikes break into.
    const meshSite = type === 'mesh' ? raidSite(F) : null;
    let meshTop = SKY;
    if (meshSite) while (meshTop < GH && isRockK(F.kind[idx(meshSite.c, meshTop)])) meshTop++;
    for (let k = 0; k < F.gals; k++) {
      if (!gl[k].open) continue;
      const g = galRow(F, k);
      const r = s.h === 2 ? g : g + 1;
      // Beams stand behind rooms, so rooms may run right to the end of the gallery.
      const last = Math.min(gl[k].r, galEnd(F, k));
      for (let c = Math.max(0, gl[k].l); c + s.w - 1 <= last; c++) {
        let open = true;
        for (const i of footprint(type, c, r)) if (F.kind[i] !== OPEN || F.roomAt[i] || F.fix[i] === LADDER || F.planAt[i]) open = false;
        if (!open) continue;
        let reach = false;
        for (let x = c; x < c + s.w; x++) if (f.dist[idx(x, g + 1)] >= 0) reach = true;
        if (!reach) continue;
        let score = Math.abs(c - S) * 0.6 + k * 1.2;
        if (s.gen) score -= k * 3;
        if (type === 'mine') {
          let v = 0;
          for (const [x, y] of around(c, r, s.w, s.h)) if (inGrid(x, y) && F.kind[idx(x, y)] === STONE && F.vein[idx(x, y)] === 1) v++;
          score -= v * 4;
        }
        if (s.beds || s.store) score -= k * 0.6;
        if (meshSite) {
          const d = c > meshSite.c ? c - meshSite.c : meshSite.c > c + s.w - 1 ? meshSite.c - (c + s.w - 1) : 0;
          score = Math.max(0, d - 2) * 3 + Math.max(0, r - meshTop - 2) * 3 + k * 0.1;
        }
        // Next to the rooms it trades with, so goods pass through the wall instead of being carried.
        const likes = LIKES[type];
        if (likes) {
          const seen = new Set();
          for (const [x, y] of around(c, r, s.w, s.h)) {
            const id = roomOn(F, x, y);
            if (!id || seen.has(id)) continue;
            seen.add(id);
            const o = F.byId.get(id);
            if (o && likes[o.type]) score -= likes[o.type];
          }
        }
        consider(c, r, [], score);
      }
    }
    return best;
  }
  const LIKES = {
    mine: { foundry: 7, depot: 3 },
    foundry: { mine: 7, shellworks: 4, armoury: 4, depot: 4, missilefab: 3 },
    shellworks: { foundry: 5, depot: 3 },
    armoury: { foundry: 5, depot: 3 },
    barracks: { farm: 1, depot: 1 },
    missilefab: { foundry: 4, depot: 2 },
    depot: { foundry: 3, mine: 3, shellworks: 3, farm: 2 },
    farm: { depot: 2, quarters: 1 },
    quarters: { farm: 1, depot: 1 },
    lab: { depot: 1 },
  };
  /** Free two-wide spots on gallery floors. */
  function freeSlots(F, f) {
    let n = 0;
    const gl = F.ai.gal;
    for (let k = 0; k < F.gals; k++) {
      if (!gl[k].open || gl[k].shaft) continue;
      const r = galRow(F, k) + 1;
      const last = Math.min(gl[k].r, galEnd(F, k));
      let run = 0;
      for (let c = Math.max(0, gl[k].l); c <= last; c++) {
        const i = idx(c, r);
        const free = F.kind[i] === OPEN && !F.roomAt[i] && F.fix[i] !== LADDER && !F.planAt[i] && f.dist[i] >= 0;
        run = free ? run + 1 : 0;
        if (run === 2) {
          n++;
          run = 0;
        }
      }
    }
    return n;
  }
  // The core is buried, so the AI armours the rock around it instead of bolting plates on. These are
  // the cells crew can reach from the core's own floor (offsets from the core's top left corner).
  const CORE_COVER = [[2, 1], [2, 0], [3, 1], [1, -1], [0, -1], [2, 2], [1, 2], [0, 2]];
  const coverCell = (F, core, [dc, dr]) => {
    const c = core.c + dc;
    const r = core.r + dr;
    return inGrid(c, r) ? idx(c, r) : -1;
  };
  function platesNearCore(F) {
    const core = F.byId.get(F.coreId);
    if (!core) return 0;
    let n = 0;
    for (const o of CORE_COVER) {
      const i = coverCell(F, core, o);
      if (i < 0) continue;
      if (F.reinf[i] > 0 || (F.planAt[i] && planById(F, F.planAt[i]) && planById(F, F.planAt[i]).type === 'reinforce')) n++;
    }
    return n;
  }
  function aiPlate(M, F) {
    const core = F.byId.get(F.coreId);
    if (!core) return false;
    for (const o of CORE_COVER) {
      const i = coverCell(F, core, o);
      if (i < 0 || F.kind[i] !== STONE || F.reinf[i] > 0 || F.planAt[i] || F.beamAt[i]) continue;
      if (placePlan(M, F, 'reinforce', colOf(i), rowOf(i)).ok) return true;
    }
    return false;
  }
  /** Rock worth armouring: around the guns and the face ends of the galleries. */
  function reinfSpots(F) {
    const out = [];
    for (const room of F.rooms) {
      const s = ROOMS[room.type];
      if (s.mount !== 'face') continue;
      for (let y = room.r - 1; y <= room.r + room.h; y++) {
        for (let x = room.c - 1; x <= room.c + room.w; x++) {
          if (!inGrid(x, y) || F.kind[idx(x, y)] !== STONE) continue;
          out.push({ i: idx(x, y), w: s.cat === 'weapons' ? 0 : 1 });
        }
      }
    }
    return out.sort((a, b) => a.w - b.w);
  }
  function reinfCount(F) {
    let n = 0;
    for (let i = 0; i < N; i++) if (F.reinf[i] > 0) n++;
    for (const p of F.plans) if (p.type === 'reinforce') n++;
    return n;
  }
  function aiReinforce(M, F) {
    for (const { i } of reinfSpots(F)) {
      if (F.reinf[i] > 0 || F.planAt[i] || F.beamAt[i]) continue;
      if (placePlan(M, F, 'reinforce', colOf(i), rowOf(i)).ok) return true;
    }
    return false;
  }

  // Growth once the economy and the guns are in hand.
  const AI_SCRIPT = [
    ['lab', 2], ['depot', 1], ['grapple', 1], ['plateCore', 2], ['reinf', 6], ['condenser', 2], ['farm', 2],
    ['missilefab', 1], ['plateCore', 4], ['reinf', 12], ['depot', 2], ['grapple', 2], ['reinf', 20], ['plateCore', 6],
  ];
  const AI_LATE = ['reinf', 'quarters', 'plateCore', 'flak', 'reinf', 'depot'];
  /** What the AI researches, in order: the first 600 points are the nodes it wanted first when research was a single tier. */
  const AI_TECH_FIRST = ['bracing', 'geoplants', 'drill', 'smelting', 'armoury', 'howitzers', 'flaktech', 'airships', 'missilery', 'guidance', 'institute', 'hydroponics', 'siege', 'reactors', 'ionics', 'fogcomb', 'strongroom', 'bulkheads', 'twinguns', 'mortars', 'bunkerbusters', 'clusters', 'railguns', 'incendiaries', 'emps', 'arcs', 'flakbatteries', 'pointguns', 'sentries'];
  /** Nodes whose rooms the standard AI never builds, so it never pays research for them. The Turtle builds all but the Reactive Plate (the AI cannot place a plate) and puts these nodes in its own research order. */
  const AI_PLAYER_ONLY_TECH = ['reactivearmour', 'shields', 'decoys', 'antidig', 'batteries', 'aquifers', 'refining', 'messhalls', 'assembly', 'medicine', 'drones', 'veterans', 'magazines', 'seismics'];
  const AI_TECH = AI_TECH_FIRST.concat(TECH_IDS.filter((id) => !AI_TECH_FIRST.includes(id))).filter((id) => !AI_PLAYER_ONLY_TECH.includes(id));
  // ---- doctrines: a hold's AI can play a style. The standard AI above is the default; a doctrine only overlays it.
  /** The numbers the standard AI uses, so a doctrine can change one without restating the rest. */
  const GUNS_STD = { from: -240, base: 2, every: 200, max: 14 }; // guns wanted: none before `from` s of war, `base` then one more every `every` s, up to `max`
  const RAID_STD = { gap: 420, retry: 60, flak: 2, margin: 2, reserve: 2, cash: 120 }; // a blimp every `gap` s; held off by `flak` flak points or `margin` defenders more than the party; `reserve` stay home; `cash` alloy beyond the blimp
  const GARRISON_STD = { per: 12, max: 8, bonus: 2, start: 0, shells: false }; // one soldier per `per` workers (and `bonus` once raided), at least `start`; `shells`: keep a kit's shells for each from the start
  /** How many guns an AI playing `doc` (or the standard one) wants `warT` seconds into the war (negative before it starts). */
  function gunsWanted(doc, warT) {
    const K = Object.assign({}, GUNS_STD, doc && doc.guns);
    return warT < K.from ? 0 : Math.min(K.max, K.base + Math.max(0, Math.floor(warT / K.every)));
  }
  /** A research order: the nodes first, then the standard order for the rest. */
  const orderFrom = (first, extra = []) => [...new Set([...first, ...AI_TECH, ...extra])];
  const DOCTRINES = {
    rusher: {
      name: 'Rusher',
      text: 'Arms early and builds guns faster than anyone, at the cost of a thinner economy.',
      order: orderFrom(['howitzers', 'twinguns', 'smelting', 'armoury', 'mortars', 'bracing', 'missilery', 'guidance', 'geoplants']),
      guns: { from: -360, base: 3, every: 150, max: 16 },
    },
    raider: {
      name: 'Raider',
      text: 'Drills soldiers early and sends blimps over the chasm often, with fewer guns at home.',
      order: orderFrom(['drill', 'airships', 'bracing', 'geoplants', 'smelting']),
      guns: { every: 260, max: 10 },
      raid: { gap: 240, retry: 40, flak: 3, margin: 3, reserve: 1, cash: 80 },
      garrison: { per: 7, max: 10, start: 3, shells: true },
      rules: (c) => {
        // A Barracks as soon as the drill is learnt, and a second once the hold has the hands for it.
        if (c.crew >= 8 && !c.cnt('barracks') && c.ok('barracks')) return 'barracks';
        if (c.crew >= 18 && hasTech(c.F, BLIMP.tech) && c.cnt('barracks') < 2 && c.ok('barracks')) return 'barracks';
        return null;
      },
    },
    turtle: {
      name: 'Turtle',
      text: 'Digs in: props ceilings the moment a Seismic Sensor feels a tremor, and builds the support and defence rooms the others skip, with fewer guns.',
      order: orderFrom(['bracing', 'bulkheads', 'geoplants', 'seismics', 'drill', 'smelting', 'batteries', 'fogcomb', 'aquifers', 'flaktech', 'decoys', 'antidig', 'messhalls', 'hydroponics', 'medicine', 'veterans', 'armoury', 'magazines', 'drones', 'assembly', 'refining', 'reactors', 'shields']),
      guns: { every: 240, max: 12 },
      raid: { gap: 600 },
      quake: 8,
      // Ahead of the guns, as soon as the first two stand: the sensor, or the warning it gives is never there when a tremor comes. Putting the
      // other cheap rooms here as well was tried (E2b) and made the Turtle lose more: it is alloy the guns needed.
      first: (c) => (c.crew >= 8 && c.cnt('seismic') < 1 && c.ok('seismic') ? 'seismic' : null),
      // After the guns and the flak: storage, water, the people and the works, and the rest against what the other side has.
      rules: (c) => {
        const { F, foe, cnt, ok, t, crew, warT, net, supply, demand } = c;
        const need = (type, n = 1) => cnt(type) < n && ok(type);
        let theirGuns = 0;
        for (const r of foe.rooms) if (r.built && ROOMS[r.type].cat === 'weapons') theirGuns++;
        // Cheap: storage for the power plant's surplus, a second source of water.
        if (crew >= 10 && cnt('geoplant') && need('battery')) return 'battery';
        if (crew >= 10 && cnt('condenser') && need('reclaimer', crew >= 24 ? 2 : 1)) return 'reclaimer';
        // The people: a sickbay, a mess hall and, with a Barracks, a drill yard.
        if (crew >= 12 && need('sickbay')) return 'sickbay';
        if (crew >= 14 && need('mess')) return 'mess';
        if (crew >= 16 && cnt('barracks') && need('yard')) return 'yard';
        // The works: assembly once there is industry to speed up, a magazine once there are guns to feed.
        if (cnt('foundry') >= 3 && need('assembly')) return 'assembly';
        let guns = 0;
        for (const r of F.rooms) if (r.built && ROOMS[r.type].cat === 'weapons') guns++;
        if (guns >= 3 && need('magazine')) return 'magazine';
        if ((F.stats.lost > 0 || warT > 300) && need('drone', crew >= 30 ? 2 : 1)) return 'drone';
        // Against what the other side has: decoys against guns, wire against raiders, a field against a battery of guns.
        if (theirGuns >= 2 && need('beacon', Math.min(3, Math.floor(theirGuns / 2)))) return 'beacon';
        if ((F.stats.raided > 0 || hasTech(foe, BLIMP.tech)) && need('mesh', 2)) return 'mesh';
        if (theirGuns >= 4 && supply - demand >= ROOMS.shieldproj.power && (t.crystal || 0) >= ROOMS.shieldproj.cost.crystal && need('shieldproj')) return 'shieldproj';
        // Crystal from ore only when there is ore to spare, so the foundries are never starved.
        if ((t.ore || 0) > 250 && (net.ore || 0) > 0.2 && need('refinery')) return 'refinery';
        return null;
      },
    },
  };
  /** What `doctrine: 'mix'` picks from, by a hash of the seed and the side. The standard AI is one of the styles. */
  const DOCTRINE_MIX = ['standard', 'rusher', 'raider', 'turtle'];
  const isDoctrine = (name) => Object.prototype.hasOwnProperty.call(DOCTRINES, name);
  /** A well-mixed number from the seed and the side alone, so choosing a doctrine never touches the match's own random stream. */
  function doctrineHash(seed, side) {
    let h = (seed ^ Math.imul(side + 1, 0x27d4eb2f)) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
  }
  /** The doctrine each side plays, as names ([side0, side1], null for the standard AI), or null if neither plays one. */
  function chooseDoctrines(want, seed, aiSides) {
    const names = [null, null];
    for (const s of aiSides) {
      let d = Array.isArray(want) ? want[s] : want;
      if (d === 'mix') d = DOCTRINE_MIX[doctrineHash(seed, s) % DOCTRINE_MIX.length];
      names[s] = isDoctrine(d) ? d : null;
    }
    return names[0] || names[1] ? names : null;
  }
  const doctrineOf = (M, side) => (M.doctrine && M.doctrine[side] ? DOCTRINES[M.doctrine[side]] : null);
  function aiCounts(F) {
    const n = {};
    for (const room of F.rooms) n[room.type] = (n[room.type] || 0) + 1;
    for (const p of F.plans) if (ROOMS[p.type]) n[p.type] = (n[p.type] || 0) + 1;
    return n;
  }
  function usable(F, type) {
    return unlocked(F, type === 'plateCore' ? 'plate' : type === 'reinf' ? 'reinforce' : type);
  }
  const WEAPONS = ['autocannon', 'twincannon', 'mortar', 'incendiary', 'howitzer', 'missile', 'cluster', 'emp', 'breaker', 'buster', 'lance', 'arc', 'railgun'];
  /** The best gun this hold can build now; `ok(type)` says whether the AI may try it (not skipped, not already refused this pass). */
  function gunType(M, F, cnt, k, ok) {
    const cr = F.totals.crystal || 0;
    const can = (type) => unlocked(F, type) && (!ok || ok(type));
    // The dear guns are not the first two: a hold saving 320 alloy for a rail gun builds nothing else meanwhile.
    if (cr >= 14 && k >= 2 && can('railgun') && cnt('railgun') <= cnt('lance')) return 'railgun';
    if (cr >= 10 && can('lance') && (cnt('lance') < cnt('breaker') || k % 3 === 2)) return 'lance';
    if (cr >= 8 && can('buster') && cnt('buster') < cnt('breaker')) return 'buster';
    if (cr >= 9 && k >= 3 && can('arc') && cnt('arc') * 3 < k) return 'arc';
    if (cr >= 6 && can('breaker')) return 'breaker';
    // Heavy guns only once there is the industry to pay for them; a few cheap ones in the meantime.
    if (cnt('foundry') >= 3 && unlocked(F, 'howitzer')) {
      if (cr >= 3 && can('cluster') && cnt('missilefab') && cnt('cluster') < cnt('missile')) return 'cluster';
      if (cr >= 4 && can('emp') && cnt('missilefab') && cnt('emp') < 1) return 'emp';
      if (cr >= 3 && can('missile') && cnt('missilefab') && cnt('missile') < cnt('howitzer') / 2) return 'missile';
      if (can('incendiary') && cnt('incendiary') < cnt('mortar')) return 'incendiary';
      if (can('mortar') && cnt('mortar') < cnt('howitzer') / 2) return 'mortar';
      if (can('howitzer')) return 'howitzer';
    }
    return can('twincannon') && cnt('twincannon') < cnt('autocannon') ? 'twincannon' : 'autocannon';
  }
  function aiWant(M, F, not) {
    const n = aiCounts(F);
    const cnt = (t) => n[t] || 0;
    const t = F.totals;
    const inc = F.income;
    const crew = workerCount(F); // the hands: what the rooms and the foundry count wants are sized by
    const mouths = F.crew.length; // everyone who needs a bunk, water and food, soldiers too
    const skip = F.ai.skip;
    const ok = (type) => !(skip[type] > M.time) && !(not && not.has(type)) && usable(F, type);
    // For gunType: a gun skipped after a failed slot gives way to the next, but one only tried and refused this think does not, or a hold that is saving would spend every pass on guns it cannot afford.
    const noSkip = (type) => !(skip[type] > M.time);
    let supply = 0;
    let demand = 0;
    let beds = 0;
    let crewWant = 4;
    const add = (type, r) => {
      const s = ROOMS[type];
      if (s.gen) supply += s.gen + (s.genDepth ? s.genDepth * Math.max(0, r - SKY + 0.5) : 0);
      demand += s.power;
      beds += s.beds || 0;
      crewWant += (s.crew || 0) * 1.5;
    };
    for (const room of F.rooms) add(room.type, room.r);
    for (const p of F.plans) if (ROOMS[p.type]) add(p.type, p.r);
    // Survival and the heart of the economy.
    if (!cnt('foundry') && ok('foundry')) return 'foundry';
    // From tier 2, with alloy to spare, the bigger bunker rooms: a plant for power, a barracks for beds, an armoury for shells.
    const big = (type, alloy) => (t.alloy || 0) >= alloy && ok(type);
    if (supply - demand < 1.5 && ok('geo')) return big('geoplant', 160) ? 'geoplant' : 'geo';
    // Crew top up from about a third full, so a unit lasts them two thirds of a belly.
    // A condenser or vat the crew cannot walk to (a shell broke the walkway out to it) makes nothing anyone can drink or eat.
    const cutOff = (type) => F.rooms.filter((r) => r.type === type && r.built && r.cut).length;
    const water = (cnt('condenser') - cutOff('condenser')) * ROOMS.condenser.out.water * inc - ((mouths + 2) * THIRST) / 0.65 - cnt('farm') * ROOMS.farm.in.water;
    const food = (cnt('farm') - cutOff('farm')) * ROOMS.farm.out.food * inc - ((mouths + 2) * HUNGER) / 0.65;
    const tr = trend(F);
    const plannedWater = F.plans.some((p) => p.type === 'condenser');
    const plannedFood = F.plans.some((p) => p.type === 'farm');
    // The trend only counts while every producer has its crew, or it just builds more idle rooms.
    const manned = (type) => F.rooms.every((r) => r.type !== type || !r.built || r.cut || r.staff > 0);
    const net = F.net;
    const settled = M.time > 240;
    if (!plannedWater && ok('condenser') && (water < 0.05 || (settled && manned('condenser') && (net.water || 0) < -0.005 && t.water < 35))) return 'condenser';
    if (!plannedFood && ok('farm') && (food < 0.03 || (settled && manned('farm') && (net.food || 0) < -0.005 && t.food < 35))) return 'farm';
    // The first two guns come before the rest of the growth once the ceasefire is within seven minutes of ending.
    const warT0 = M.time - M.warAt;
    if (warT0 > -420) {
      let armed = 0;
      for (const type of WEAPONS) armed += cnt(type);
      if (armed < 2) {
        const g0 = gunType(M, F, cnt, armed, noSkip);
        if (ok(g0)) return g0;
      }
    }
    // A blimp has been over: soldiers to meet the next, so a Barracks comes before the rest of the growth.
    if (F.stats.raided > 0 && !cnt('barracks') && !F.plans.some((p) => p.type === 'barracks') && ok('barracks')) return 'barracks';
    // ...and sentry guns on the floor to back them, Barracks or not: one after the first blimp, two after the second.
    if (cnt('sentry') < Math.min(2, F.stats.raided) && ok('sentry')) return 'sentry';
    // Hands before rooms: a room nobody can work is alloy wasted.
    if (beds - mouths <= 1 && crew < crewWant && beds < 72 && ok('quarters')) return big('barracks', 160) ? 'barracks' : 'quarters';
    const oreIn = cnt('mine') * 0.42 * inc + cnt('grapple') * 0.08 * inc;
    if (oreIn < cnt('foundry') * 0.6 * inc + 0.05 && (t.ore || 0) < 120 && cnt('mine') < 9 && ok('mine')) return 'mine';
    // Shelf space: a depot before the stores fill and the works stop.
    let held = 0;
    let room4 = 0;
    for (const room of F.rooms) {
      const cap = ROOMS[room.type].store;
      if (!cap || !room.built) continue;
      held += invTotal(room);
      room4 += cap;
    }
    if (held > room4 * 0.75 && !F.plans.some((p) => p.type === 'depot') && ok('depot')) return 'depot';
    if (!cnt('lab') && (crew >= 10 || M.time > 360) && ok('lab')) return 'lab';
    // A doctrine may ask for a room ahead of the guns (the first two have come already). A hold short of alloy wants a gun at every
    // think, so wishes that wait for the guns to be satisfied are never reached until late in the match.
    const view = (warT) => ({ M, F, foe: M.sides[1 - F.side], cnt, ok, big, t, crew, beds, mouths, warT, net, supply, demand });
    if (F.ai.doc && F.ai.doc.first) {
      const w = F.ai.doc.first(view(M.time - M.warAt));
      if (w) return w;
    }
    // The war: a gun more every few minutes from just before the ceasefire ends, and their ammunition.
    const warT = M.time - M.warAt;
    let guns = 0;
    for (const type of WEAPONS) guns += cnt(type);
    const gunsWant = gunsWanted(F.ai.doc, warT);
    if (guns < gunsWant) {
      if (!cnt('shellworks') && ok('shellworks')) return 'shellworks';
      const g = gunType(M, F, cnt, guns, noSkip);
      if (ok(g)) return g;
    }
    const threat = aiThreat(M, F, cnt);
    if (threat) return threat;
    // Industry grows with the crew: a foundry for every seven hands, and the mines to feed them.
    const foundryWant = Math.min(6, Math.max(1, Math.round(crew / 7)));
    if (cnt('foundry') < foundryWant && !F.plans.some((p) => p.type === 'foundry') && ok('foundry')) return 'foundry';
    if (!cnt('lab') && ok('lab')) return 'lab';
    if ((t.ore || 0) > 120 && (net.ore || 0) > 0.1 && cnt('foundry') < 6 && !F.plans.some((p) => p.type === 'foundry') && ok('foundry')) return 'foundry';
    if (beds - mouths <= 1 && crew < crewWant && beds < 72 && ok('quarters')) return big('barracks', 160) ? 'barracks' : 'quarters';
    if (needCrystal(F) && !cnt('grapple') && ok('grapple')) return 'grapple'; // crystal from salvage
    let shellUse = 0;
    for (const room of F.rooms) {
      const s = ROOMS[room.type];
      if (s.ammo && s.ammo.shells) shellUse += (s.ammo.shells / s.reload) * 0.7;
    }
    const shellCap = cnt('shellworks') * 0.4 + cnt('armoury') * 1;
    if (shellUse > shellCap * inc && (t.shells || 0) < 60 && cnt('shellworks') + cnt('armoury') < 5 && ok('shellworks')) return big('armoury', 200) ? 'armoury' : 'shellworks';
    if (cnt('missile') && !cnt('missilefab') && ok('missilefab')) return 'missilefab';
    if (warT > 0 && cnt('flak') < Math.min(3, 1 + Math.floor(warT / 600)) && (t.crystal || 0) >= 1 && ok('flak')) return 'flak';
    // A doctrine's own wishes come after the war and the shells and before the general growth.
    if (F.ai.doc && F.ai.doc.rules) {
      const w = F.ai.doc.rules(view(warT));
      if (w) return w;
    }
    // Growth.
    const reinf = reinfCount(F);
    const plates = platesNearCore(F);
    for (const [type, want] of AI_SCRIPT) {
      if (!ok(type)) continue;
      if (type === 'plateCore') {
        if (plates < want) return type;
        continue;
      }
      if (type === 'reinf') {
        if (reinf < want) return type;
        continue;
      }
      if (cnt(type) >= want) continue;
      const cost = ROOMS[type].cost;
      if (cost.crystal && (t.crystal || 0) < cost.crystal) continue;
      return type;
    }
    for (let k = 0; k < AI_LATE.length; k++) {
      const type = AI_LATE[(F.ai.late + k) % AI_LATE.length];
      if (!ok(type)) continue;
      if (type === 'plateCore' && plates >= CORE_COVER.length) continue;
      if (type === 'quarters' && (beds > mouths + 2 || beds >= 72)) continue;
      const real = ROOMS[type];
      if (real && real.cost.crystal && (t.crystal || 0) < real.cost.crystal) continue;
      F.ai.late++;
      return type === 'quarters' && big('barracks', 160) ? 'barracks' : type;
    }
    return null;
  }
  function aiThreat(M, F, cnt) {
    if (M.ceasefire > 150) return null;
    const foe = M.sides[1 - F.side];
    let guns = 0;
    let heavy = 0;
    for (const r of foe.rooms) {
      if (ROOMS[r.type].cat !== 'weapons') continue;
      guns++;
      if (r.type !== 'autocannon' && r.type !== 'twincannon') heavy++;
    }
    if (!guns) return null;
    const skip = (k) => F.ai.skip[k] > M.time;
    let ours = 0;
    for (const type of WEAPONS) ours += cnt(type);
    const plates = platesNearCore(F);
    if (plates < 2 && !skip('plateCore')) return 'plateCore';
    if (!cnt('shellworks') && !skip('shellworks')) return 'shellworks';
    const gun = gunType(M, F, cnt, ours, (t) => !skip(t));
    if (!ours && !skip(gun)) return gun;
    if (plates < Math.min(CORE_COVER.length, 2 + guns + heavy) && !skip('plateCore')) return 'plateCore';
    if (ours < Math.min(4, guns + 1) && !skip(gun)) return gun;
    if (heavy && usable(F, 'flak') && cnt('flak') < Math.min(3, heavy) && (F.totals.crystal || 0) >= 1 && !skip('flak')) return 'flak';
    return counterDefence(foe, cnt, F.totals.crystal || 0, (t) => usable(F, t) && !skip(t));
  }
  /**
   * What the AI adds against what the other side has built: point defence against rockets, pulse rounds, fire shells and cluster
   * rounds (two or more of them), and heavy flak against a battery of heavy guns once it has two ordinary flak points. `ok(type)` says
   * a type is researched and not on the skip list. Pure, so a test can poke it.
   */
  function counterDefence(foe, cnt, crystal, ok) {
    let air = 0;
    let heavy = 0;
    for (const r of foe.rooms) {
      if (!r.built) continue;
      const sh = ROOMS[r.type].shot;
      if (sh === 'missile' || sh === 'cluster' || sh === 'emp' || sh === 'fire') air++;
      else if (sh === 'heavy' || sh === 'buster' || sh === 'breaker') heavy++;
    }
    if (air >= 2 && cnt('pointdef') < Math.min(3, air) && crystal >= ROOMS.pointdef.cost.crystal && ok('pointdef')) return 'pointdef';
    if (heavy >= 3 && cnt('flak') >= 2 && cnt('heavyflak') < 2 && crystal >= ROOMS.heavyflak.cost.crystal && ok('heavyflak')) return 'heavyflak';
    return null;
  }

  /** Stocks per second over the last couple of minutes. */
  function trend(F) {
    const h = F.ai.hist;
    if (h.length < 4) return null;
    const a = h[0];
    const b = h[h.length - 1];
    const dt = b.t - a.t;
    return { water: (b.water - a.water) / dt, food: (b.food - a.food) / dt };
  }
  /** How many guns in hold `foe` can shoot a blimp down: flak, not point defence, which cannot touch one. */
  function blimpFlak(foe) {
    let n = 0;
    for (const room of foe.rooms) if (room.built && ROOMS[room.type].intercept && ROOMS[room.type].intercept.blimps) n++;
    return n;
  }
  /** Send soldiers over in a blimp when the odds look good: tier 2, soldiers to spare, little flak and few soldiers on their side. */
  function aiRaid(M, F) {
    const ai = F.ai;
    if (M.time < (ai.raidAt || 0) || M.ceasefire > 0 || lullNear(M) || F.easing || !hasTech(F, BLIMP.tech) || blimpsOf(M, F.side)) return;
    const R = Object.assign({}, RAID_STD, ai.doc && ai.doc.raid);
    const n = Math.min(BLIMP.cap, boarders(F).length - R.reserve); // the rest stay to hold the hold
    if (n < 2 || (F.totals.alloy || 0) < BLIMP.cost.alloy + R.cash) return;
    const foe = M.sides[1 - F.side];
    const flak = blimpFlak(foe);
    if (flak >= R.flak || soldierCount(foe) + sentryCount(foe) >= n + R.margin || whyNoRaid(M, F, n)) {
      ai.raidAt = M.time + R.retry; // look again soon
      return;
    }
    if (launchBlimp(M, F, n)) ai.raidAt = M.time + R.gap;
  }
  function aiThink(M, F) {
    const ai = F.ai;
    if (!F.tasks) return;
    if (!ai.hist.length || M.time - ai.hist[ai.hist.length - 1].t >= 20) {
      ai.hist.push({ t: M.time, water: F.totals.water || 0, food: F.totals.food || 0 });
      if (ai.hist.length > 8) ai.hist.shift();
    }
    const core = F.byId.get(F.coreId);
    const st = core ? roomStands(F, core) : [];
    if (!st.length) return;
    const f = field(F, st[0]);
    aiShore(M, F);
    // A sensor has felt a tremor coming: a turtle props every weak ceiling it can reach before the shaking starts.
    if (ai.doc && ai.doc.quake && M.ev && M.ev.phase === 'warn' && M.ev.sensed[F.side]) aiShore(M, F, ai.doc.quake);
    aiRubble(M, F);
    aiBridge(M, F);
    // A small garrison, once there is a barracks to drill it in.
    // Two more once a blimp has come over: it will come again.
    const G = Object.assign({}, GARRISON_STD, ai.doc && ai.doc.garrison);
    const wantG = Math.max(G.start, Math.min(G.max, Math.floor(workerCount(F) / G.per) + Math.min(G.bonus, F.stats.raided)));
    F.garrison = barracksFor(F) ? wantG : 0;
    // Once raided, keep a kit's shells in the stores for every soldier still to be drilled, Barracks or not yet: the guns
    // used them all while the Barracks was going up, and a hold with no shells could not issue a kit to anyone.
    F.shellFloor = F.stats.raided > 0 || G.shells ? KIT.shells * Math.max(0, Math.min(wantG, garrisonMax(F)) - soldierCount(F)) : 0; // recruits still drilling are not counted: their kit is issued when they finish
    if (F.stats.raided > 0 && techAvail(F, 'drill') && F.project !== 'drill') F.project = 'drill'; // soldiers first once a blimp has been over
    aiRaid(M, F);
    // Give up on blueprints that have sat for minutes without anyone starting them.
    for (const p of [...F.plans]) {
      if (isFix(p.type) || p.prog > 0 || M.time - (p.at || 0) < 300) continue;
      cancelPlan(F, p);
      ai.skip[p.type] = M.time + 60;
    }
    // A prop the crew cannot reach never gets built, and the dig it was meant to secure never ends.
    // Drop it so aiShore plans another where they can stand.
    for (const p of [...F.plans]) {
      if (p.type === 'beam' && p.prog === 0 && p.unreach != null && M.time - p.unreach > 60) cancelPlan(F, p);
    }
    ai.exps = (ai.exps || []).filter((e) => M.time - e.at < 240 && e.cells.some((i) => isRockK(F.kind[i])));
    ai.exp = ai.exps.length >= 3 ? ai.exps[0] : null;
    let roomPlans = 0;
    let owed = 0;
    for (const p of F.plans) {
      if (!isFix(p.type)) roomPlans++;
      owed += planNeeds(p).alloy || 0;
    }
    // Alloy on its way to the stores counts too: the haulers are only walking it across.
    let carried = 0;
    for (const cr of F.crew) if (cr.carry && cr.carry.k === 'alloy' && cr.job && cr.job.k === 'haul' && !cr.job.plan) carried += cr.carry.n;
    const alloy = (F.totals.alloy || 0) + carried - owed;
    // Under five minutes of water the crew can reach, and no source of it standing where they can walk or on the drawing board:
    // the cap on open blueprints is lifted, and it digs for one with under 30 alloy. Other buys still go ahead: holding them
    // back left a hold that could not yet afford a condenser buying nothing at all.
    ai.thirst = waterLeft(F) < 300 && !waterSource(F);
    if (!ai.thirst && roomPlans >= 2 + Math.floor(Math.max(0, alloy) / 150)) return;
    // Take the first wish that has somewhere to go; dig more hold for the first that hasn't.
    const not = new Set();
    let dug = !!ai.exp;
    // Keep ahead: dig a fresh stretch while there is little room left for inside rooms.
    if (!dug && ai.exps.filter((e) => !e.face).length < 1 && alloy >= 60 && freeSlots(F, f) < 3) {
      const cells = aiExpand(M, F, false, needCrystal(F) && (F.totals.crystal || 0) < 12);
      if (cells) ai.exps.push({ at: M.time, cells });
    }
    // While saving up for something dear, only rooms that grow the income may jump the queue.
    let saving = false;
    let savingWar = false; // saving for the first guns: only necessities may jump the queue
    let weapons = 0;
    for (const room of F.rooms) if (ROOMS[room.type].cat === 'weapons') weapons++;
    for (const p of F.plans) if (!isFix(p.type) && ROOMS[p.type].cat === 'weapons') weapons++;
    for (let k = 0; k < 5; k++) {
      const want = aiWant(M, F, not);
      if (k === 0) ai.lastWant = want;
      if (!want) return;
      not.add(want);
      if (saving && !GROWTH.has(want)) continue;
      if (savingWar && !NEEDS.has(want)) continue;
      if (want === 'plateCore') {
        if (alloy >= 30 && aiPlate(M, F)) return;
        ai.skip.plateCore = M.time + 40;
        continue;
      }
      if (want === 'reinf') {
        if (alloy >= 40 && aiReinforce(M, F)) return;
        ai.skip.reinf = M.time + 40;
        continue;
      }
      const s = ROOMS[want];
      const urgent = want === 'geo' || want === 'geoplant' || want === 'condenser' || want === 'farm' || want === 'foundry' || want === 'mine';
      if ((s.cost.alloy || 0) * (urgent ? 0.4 : 0.7) > alloy) {
        saving = true;
        if (WAR_WISH.has(want) && weapons < 2 && M.time - M.warAt > -300) savingWar = true;
        continue;
      }
      const spot = aiSlot(M, F, want, f);
      if (spot) {
        for (const [x, y] of spot.beams) aiPlan(M, F, 'beam', x, y);
        const r = placePlan(M, F, want, spot.c, spot.r);
        if (r.ok) {
          for (const [x, y] of spot.extra) aiMark(F, x, y);
          return;
        }
        ai.skip[want] = M.time + 30;
        continue;
      }
      // A face room waits on its own dig, not behind the halls being stretched inland.
      const face = s.mount === 'face';
      // Digging costs no alloy: a hold about to run dry digs for its water however little it holds.
      if ((face ? ai.exps.some((e) => e.face) : dug) || (alloy < 30 && !(ai.thirst && WATER.has(want)))) continue;
      const wantCrystal = (needCrystal(F) && (F.totals.crystal || 0) < 12) || !!s.cost.crystal;
      const cells = aiExpand(M, F, face, wantCrystal);
      if (cells) {
        ai.exps.push({ at: M.time, cells, face });
        if (!face) dug = true;
      } else ai.skip[want] = M.time + 90;
    }
  }

  /**
   * A room the crew can no longer walk to: lay the ladders that join it up again, water first. One bridge at a time: the
   * next waits until this one is built, or dropped after two minutes untouched (nobody could reach it or pay for it).
   */
  function aiBridge(M, F) {
    const ai = F.ai;
    if (ai.bridge && ai.bridge.length) {
      const open = F.plans.filter((p) => ai.bridge.includes(p.id));
      if (open.length && M.time - ai.bridgeAt < 120) return;
      for (const p of open) if (p.prog === 0) cancelPlan(F, p);
      ai.bridge = null;
    }
    const cut = F.rooms.filter((r) => r.built && r.cut && (ROOMS[r.type].crew || ROOMS[r.type].store));
    if (!cut.length) return;
    const rank = (r) => {
      const s = ROOMS[r.type];
      return r.type === 'core' ? -1 : WATER.has(r.type) ? 0 : s.out && s.out.food ? 1 : s.out || s.gen ? 2 : 3; // the core and its stores first
    };
    cut.sort((a, b) => rank(a) - rank(b));
    for (const room of cut) {
      const cells = bridgeCells(F, room, true);
      if (!cells || !cells.length) continue; // no way across
      const ids = [];
      for (const i of cells) {
        // A ladder already planned on the way (the AI's own digging plans them too) becomes part of the bridge.
        const old = F.planAt[i] && planById(F, F.planAt[i]);
        if (old && old.type === 'ladder') {
          old.bridge = true;
          movePlan(F, old, true);
          ids.push(old.id);
          continue;
        }
        const r = placePlan(M, F, 'ladder', colOf(i), rowOf(i), { first: true, bridge: true });
        if (r.ok) ids.push(r.plan.id);
      }
      if (ids.length) {
        ai.bridge = ids;
        ai.bridgeAt = M.time;
        return;
      }
    }
  }
  const GROWTH = new Set(['geo', 'geoplant', 'condenser', 'farm', 'quarters', 'barracks', 'mine', 'foundry', 'depot']);
  const NEEDS = new Set(['geo', 'geoplant', 'condenser', 'farm']); // power, water and food
  const WATER = new Set(['condenser', 'fogcol', 'reclaimer']);
  /** Seconds the water the crew can reach lasts at a unit a belly, with nothing more made. */
  function waterLeft(F) {
    const stock = (F.totals.water || 0) - ((F.stranded && F.stranded.water) || 0);
    return stock / Math.max(1e-6, F.crew.length * THIRST);
  }
  /** A water source the crew can walk to, or one on the drawing board. */
  function waterSource(F) {
    for (const r of F.rooms) if (WATER.has(r.type) && r.built && !r.cut) return true;
    return F.plans.some((p) => WATER.has(p.type));
  }
  const WAR_WISH = new Set(['shellworks', 'armoury', 'autocannon', 'twincannon', 'mortar', 'incendiary', 'howitzer', 'missile', 'cluster', 'emp', 'breaker', 'buster', 'lance', 'arc', 'railgun', 'flak', 'heavyflak', 'pointdef']);
  /** Hand a side to the AI (the tests use it to play the player's hold). */
  function autopilot(M, side) {
    const F = M.sides[side];
    if (!F.ai) F.ai = newAi(DIFFS[M.diff] || DIFFS.normal, F, doctrineOf(M, F.side));
  }
  function aiStep(M, F, dt) {
    const ai = F.ai;
    ai.t -= dt;
    // Rare wreckage: after a reaction delay that depends on the difficulty, send an arm if it can reach.
    for (const p of M.wreck) {
      if (!p.rare || p.snag || ai.seen[p.id] === Infinity) continue;
      if (ai.seen[p.id] == null) {
        const [lo, hi] = ai.react;
        ai.seen[p.id] = M.time + lo + rand(M) * (hi - lo);
      }
      if (M.time < ai.seen[p.id]) continue;
      ai.seen[p.id] = rand(M) < ai.snag ? (snagWreck(M, F.side, p.id) ? M.time + 5 : Infinity) : Infinity;
    }
    for (const k in ai.seen) if (!M.wreck.some((p) => p.id === +k)) delete ai.seen[k];
    if (ai.t > 0) return;
    ai.t = ai.think;
    aiThink(M, F);
  }

  // ================================================================ match
  function createMatch(opts = {}) {
    const seed = opts.seed >>> 0 || 1;
    const diff = DIFFS[opts.diff] ? opts.diff : 'normal';
    const D = DIFFS[diff];
    // One terrain per side: the same wall (the face is drawn before cover is used), a core buried to that side's depth.
    // `opts.cover` is [yours, theirs] and is what a save passes back in.
    const cover = opts.cover || [D.cover, D.foeCover];
    const T0 = makeTerrain(seed, cover[0]);
    const T1 = makeTerrain(seed, cover[1]);
    const M = {
      seed,
      diff,
      time: 0,
      ceasefire: opts.ceasefire != null ? opts.ceasefire : D.ceasefire,
      rs: (seed * 2654435761) >>> 0,
      sides: [],
      shots: [],
      blimps: [],
      nextBlimp: 1,
      beams: [],
      wreck: [],
      wreckT: [8, 8],
      rareT: [55, 70],
      nextWreck: 1,
      nextShot: 1,
      events: [],
      over: false,
      winner: -1,
    };
    M.warAt = M.ceasefire;
    M.ev = null;
    M.doctrine = chooseDoctrines(opts.doctrine, seed, opts.ai || [1]);
    M.sides.push(makeFortress(0, T0, { income: 1, aim: 1 }));
    M.sides.push(makeFortress(1, T1, { income: D.income, aim: D.aim }));
    for (const s of opts.ai || [1]) {
      const F = M.sides[s];
      if (s === 0) {
        F.income = D.income;
        F.aimMul = D.aim;
      }
      F.ai = newAi(D, F, doctrineOf(M, s));
    }
    for (const F of M.sides) {
      structure(F);
      buildTasks(M, F);
    }
    // A little wreckage is already drifting up when the siege starts.
    for (const side of [0, 1]) for (let k = 0; k < 3; k++) spawnWreck(M, side, false, true);
    if (opts.events) newEv(M);
    M.wx = null;
    if (opts.weather) newWx(M);
    M.events.length = 0;
    return M;
  }

  function step(M, dt) {
    if (M.over) return;
    M.time += dt;
    if (M.ceasefire > 0) {
      M.ceasefire = Math.max(0, M.ceasefire - dt);
      if (M.ceasefire === 0) M.events.push({ t: 'ceasefireOver' });
    }
    for (const F of M.sides) {
      collapses(M, F, dt);
      F.taskT -= dt;
      if (F.taskT <= 0) {
        F.taskT = 0.5;
        // On Easy an AI eases off while its foe is far behind: its guns load at half speed and it sends no blimps.
        const easing = !!F.ai && !!(DIFFS[M.diff] || {}).ease && farBehind(M, 1 - F.side);
        if (easing !== !!F.easing) M.events.push({ t: 'easing', side: F.side, on: easing });
        F.easing = easing;
        buildTasks(M, F);
        posts(M, F);
        draft(M, F);
      }
      runCrew(M, F, dt);
      fights(M, F, dt);
      raiders(M, F, dt);
      work(M, F, dt);
      shieldStep(M, F, dt);
      sentryStep(M, F, dt);
      droneStep(M, F, dt);
      magazineStep(F, dt);
      F.corrT = (F.corrT || 0) + dt;
      if (F.corrT >= 1) {
        corrode(M, F, F.corrT);
        F.corrT = 0;
      }
    }
    for (const F of M.sides) weapons(M, F, dt);
    shots(M, dt);
    blimps(M, dt);
    for (const F of M.sides) flak(M, F, dt);
    for (const F of M.sides) for (const room of F.rooms) if (room.stun > 0) room.status = 'stunned'; // over any stale 'working' the loops above left
    for (let i = M.beams.length - 1; i >= 0; i--) {
      M.beams[i].t -= dt;
      if (M.beams[i].t <= 0) M.beams.splice(i, 1);
    }
    wreckage(M, dt);
    if (M.wx) wxStep(M, dt);
    if (M.ev) eventStep(M, dt);
    for (const F of M.sides) if (F.ai && !M.over) aiStep(M, F, dt);
  }

  // ================================================================ save
  const r1 = (v) => Math.round(v * 10) / 10;
  const r2 = (v) => Math.round(v * 100) / 100;
  const invOut = (o) => {
    const out = {};
    for (const k in o) if (o[k] > 0.001) out[k] = r2(o[k]);
    return out;
  };
  function serialise(M) {
    return {
      v: 3,
      seed: M.seed,
      diff: M.diff,
      cv: M.sides.map((F) => F.cover),
      time: M.time,
      ceasefire: M.ceasefire,
      warAt: M.warAt,
      rs: M.rs,
      ...(M.ev ? { ev: { ...M.ev, told: [...M.ev.told], sensed: [...M.ev.sensed] } } : {}),
      ...(M.wx ? { wx: { ...M.wx } } : {}),
      ...(M.doctrine ? { doctrine: [...M.doctrine] } : {}),
      wreckT: M.wreckT,
      rareT: M.rareT,
      nextWreck: M.nextWreck,
      wreck: M.wreck.map((g) => ({ ...g, loot: { ...g.loot } })),
      blimps: M.blimps.map((b) => ({ id: b.id, owner: b.owner, x: r1(b.x), y: b.y, hp: r1(b.hp), phase: b.phase, t: r1(b.t), unloadT: r1(b.unloadT || 0), col: b.col, cargo: b.cargo })),
      nextBlimp: M.nextBlimp,
      ai: M.sides.map((F) => !!F.ai),
      sides: M.sides.map((F) => {
        const list = (arr, keep) => {
          const out = [];
          for (let i = 0; i < N; i++) if (keep(arr[i], i)) out.push([i, r1(arr[i])]);
          return out;
        };
        return {
          kind: Array.from(F.kind).join(''),
          rock: list(F.rockHp, (v, i) => isRockK(F.kind[i]) && v < (F.kind[i] === RUBBLE ? RUBBLE_HP : F.vein[i] ? VEIN_HP : ROCK_HP)),
          vein: list(F.vein, (v, i) => v > 0 && F.kind[i] === STONE).map(([i, v]) => [i, v]),
          reinf: list(F.reinf, (v) => v > 0),
          fix: Array.from(F.fix, (v, i) => (v ? [i, v, r1(F.fixHp[i])] : null)).filter(Boolean),
          crack: list(F.crack, (v) => v > 0.05),
          marks: Array.from(F.mark, (v, i) => (v ? i : -1)).filter((i) => i >= 0),
          dig: list(F.digP, (v) => v > 0),
          rooms: F.rooms.map((r) => ({ id: r.id, type: r.type, c: r.c, r: r.r, hp: r1(r.hp), en: r.enabled, t: r1(r.timer), tg: r.target, sn: r.snag, snT: r1(r.snagT || 0), sd: r1(r.snagDur || 0), so: r.snagOrdered ? 1 : 0, ss: r1(r.snagStall || 0), inv: invOut(r.inv), b: r.built, ...(r.stun > 0 || r.stunImm > 0 ? { st: r1(r.stun), si: r1(r.stunImm), sl: r1(r.stunLen) } : {}), ...(r.burn > 0 ? { bn: r1(r.burn) } : {}), ...(r.shield > 0 || r.shDelay > 0 || r.shDown > 0 || r.soaked > 0 ? { sh: r1(r.shield), sdl: r1(r.shDelay), sdn: r1(r.shDown), sk: r1(r.soaked) } : {}), ...(r.charge > 0 ? { ch: r1(r.charge) } : {}) })),
          nextId: F.nextId,
          plans: F.plans.map((p) => ({ id: p.id, type: p.type, c: p.c, r: p.r, cells: p.cells, have: invOut(p.have), prog: r1(p.prog), rebuild: p.rebuild, at: r1(p.at || 0), bridge: p.bridge ? 1 : undefined })),
          nextPlan: F.nextPlan,
          crew: F.crew.map((cr) => ({ id: cr.id, at: cr.at, water: r2(cr.water), food: r2(cr.food), rest: r2(cr.rest), hp: r1(cr.hp), carry: cr.carry ? { k: cr.carry.k, n: r2(cr.carry.n) } : null, post: cr.post, ...(cr.sol ? { sol: 1 } : {}), ...(cr.vet ? { vet: 1 } : {}) })),
          garrison: F.garrison,
          raid: F.raid.map((rd) => ({ id: rd.id, owner: rd.owner, at: rd.at, hp: r1(rd.hp), mx: rd.mx, ...(rd.mode === 'dig' ? { dig: 1, col: rd.col } : {}) })),
          rope: Array.from(F.rope, (v, i) => (v ? i : -1)).filter((i) => i >= 0),
          nextRaid: F.nextRaid,
          nextCrew: F.nextCrew,
          tech: Object.keys(F.tech),
          tprog: Object.fromEntries(Object.entries(F.tprog).map(([k, v]) => [k, r1(v)])),
          project: F.project,
          arriveT: r1(F.arriveT),
          made: r1(F.made || 0),
          stats: F.stats,
          ai: F.ai ? { skip: F.ai.skip, late: F.ai.late, gal: F.ai.gal } : null,
        };
      }),
    };
  }
  function restore(save) {
    if (!save || save.v !== 3) return null;
    // A siege saved before the two holds had their own depth has no `cv`: both were buried to the one difficulty depth.
    const D = DIFFS[save.diff] || DIFFS.normal;
    const M = createMatch({ seed: save.seed, diff: save.diff, cover: save.cv || [D.cover, D.cover], ai: save.ai ? save.ai.map((a, i) => (a ? i : -1)).filter((i) => i >= 0) : [1], doctrine: save.doctrine });
    M.time = save.time;
    M.ceasefire = save.ceasefire;
    M.warAt = save.warAt != null ? save.warAt : M.time + M.ceasefire;
    M.rs = save.rs >>> 0;
    M.ev = save.ev ? { ...save.ev, told: [...save.ev.told], sensed: [...save.ev.sensed] } : null; // a save with no `ev` is a siege without events
    M.wx = save.wx ? { ...save.wx } : null; // nor one with no `wx` weather
    M.wreckT = save.wreckT;
    M.rareT = save.rareT;
    M.nextWreck = save.nextWreck;
    M.wreck = save.wreck || [];
    M.blimps = (save.blimps || []).map((b) => ({ ...b, cargo: [...b.cargo] }));
    M.nextBlimp = save.nextBlimp || M.blimps.reduce((m, b) => Math.max(m, b.id + 1), 1);
    save.sides.forEach((s, side) => {
      const F = M.sides[side];
      for (const room of [...F.rooms]) removeRoom(F, room);
      F.crew = [];
      F.plans = [];
      F.planAt.fill(0);
      F.beamAt.fill(0);
      F.claims.clear();
      F.vein.fill(0);
      for (const [i, v] of s.vein) F.vein[i] = v;
      for (let i = 0; i < N; i++) {
        F.kind[i] = Number(s.kind[i]);
        const k = F.kind[i];
        F.rockHp[i] = k === STONE ? (F.vein[i] ? VEIN_HP : ROCK_HP) : k === RUBBLE ? RUBBLE_HP : 0;
      }
      for (const [i, v] of s.rock) F.rockHp[i] = v;
      F.reinf.fill(0);
      for (const [i, v] of s.reinf) F.reinf[i] = v;
      F.fix.fill(0);
      F.fixHp.fill(0);
      for (const [i, v, hp] of s.fix) {
        F.fix[i] = v;
        F.fixHp[i] = hp;
      }
      F.crack.fill(0);
      for (const [i, v] of s.crack) F.crack[i] = v;
      F.mark.fill(0);
      for (const i of s.marks) F.mark[i] = 1;
      F.digP.fill(0);
      for (const [i, v] of s.dig) F.digP[i] = v;
      if (s.tech) {
        for (const id of s.tech) if (TECH[id]) F.tech[id] = true;
        for (const id in s.tprog || {}) if (TECH[id] && !F.tech[id]) F.tprog[id] = s.tprog[id];
        F.project = s.project && TECH[s.project] && !F.tech[s.project] ? s.project : null;
      } else grantTech(F, techForTier(s.tier || 1)); // a save from before the tree: the tier it had unlocked these
      for (const r of s.rooms) {
        F.nextId = r.id;
        const room = addRoom(F, r.type, r.c, r.r, r.b == null ? 1 : r.b);
        room.hp = r.hp;
        room.enabled = r.en;
        room.timer = r.t;
        room.target = r.tg;
        room.snag = r.sn || 0;
        room.snagT = r.snT || 0;
        room.snagDur = r.sd || 0;
        room.snagOrdered = !!r.so;
        room.snagStall = r.ss || 0;
        room.stun = r.st || 0;
        room.stunImm = r.si || 0;
        room.stunLen = r.sl || 0;
        room.burn = r.bn || 0;
        room.shield = r.sh || 0;
        room.shDelay = r.sdl || 0;
        room.shDown = r.sdn || 0;
        room.soaked = r.sk || 0;
        room.charge = r.ch || 0;
        room.inv = { ...r.inv };
        if (r.type === 'core') F.coreId = room.id;
      }
      F.nextId = s.nextId;
      for (const p of s.plans) {
        const plan = { id: p.id, type: p.type, c: p.c, r: p.r, cells: p.cells || [], have: { ...p.have }, inc: {}, prog: p.prog, rebuild: p.rebuild, status: 'digging', at: p.at || 0, bridge: !!p.bridge };
        F.plans.push(plan);
        for (const i of footprint(p.type, p.c, p.r)) (p.type === 'beam' ? F.beamAt : F.planAt)[i] = plan.id;
      }
      F.nextPlan = s.nextPlan;
      for (const c of s.crew) {
        const cr = addCrew(F, colOf(c.at), rowOf(c.at));
        Object.assign(cr, { id: c.id, water: c.water, food: c.food, rest: c.rest, hp: c.hp, carry: c.carry, post: c.post, sol: c.sol ? 1 : 0, vet: c.vet ? 1 : 0 });
      }
      F.nextCrew = s.nextCrew;
      F.garrison = s.garrison || 0;
      F.raid = (s.raid || []).map((rd) => makeRaider(F, rd.owner, rd.at, rd.hp));
      F.raid.forEach((rd, k) => {
        rd.id = s.raid[k].id;
        if (s.raid[k].mx) rd.mx = s.raid[k].mx;
        if (s.raid[k].dig) {
          rd.mode = 'dig';
          rd.col = s.raid[k].col;
        }
      });
      F.ropes = 0;
      for (const i of s.rope || []) {
        F.rope[i] = 1;
        F.ropes++;
      }
      F.nextRaid = s.nextRaid || F.raid.reduce((m, rd) => Math.max(m, rd.id + 1), 1);
      F.arriveT = s.arriveT;
      F.made = s.made || 0;
      Object.assign(F.stats, s.stats);
      if (F.ai && s.ai) {
        F.ai.skip = s.ai.skip || {};
        F.ai.late = s.ai.late || 0;
        if (s.ai.gal) F.ai.gal = s.ai.gal;
      }
      touch(F);
      structure(F);
      F.taskT = 0;
      buildTasks(M, F);
    });
    return M;
  }

  // Exports
  WG.brinkhold = {
    lullOn, lullNear, gunsSilent, quietLeft, wxMul, startLull, startBoon,
    WX: { KINDS: WX_KINDS, FROM: WX_FROM, CHECK: WX_CHECK, CHANCE: WX_CHANCE, GAP: WX_GAP, WARN: WX_WARN, LEN: WX_LEN, LEN_BEHIND: WX_LEN_BEHIND, GALE_SCRAP: WX_GALE_SCRAP, FOG_MUL: WX_FOG_MUL, BOON_FIRST: WX_BOON_FIRST, BOON_EVERY: WX_BOON_EVERY, RICH_MUL: WX_RICH_MUL, RICH_TIME: WX_RICH_TIME, DEW_WATER: WX_DEW_WATER, DEW_MUL: WX_DEW_MUL, DEW_TIME: WX_DEW_TIME, RELIEF: WX_RELIEF, RELIEF_BELOW: WX_RELIEF_BELOW },
    C, GW, SKY, ROCK, GH, N, GAP, WORLD_W, GROUND_Y, BOTTOM_Y, GRAV,
    AIR, VOID, STONE, OPEN, BED, RUBBLE, LADDER, BEAM,
    ROOMS, FIX, ORDER, BUILDABLE, DIFFS, RES, TECH, BRANCHES, TECH_OF, hasTech, unlocked, needsText, techAvail, nextTech, setProject, grantTech, techDepth, DIG_TIME, RUBBLE_TIME, SNAG_TIME, SNAG_STALL, SNAG_BREAK, ARRIVE, SPAN, REINF_SPAN, CRACK_TIME, CARRY, WALK, CLIMB,
    idx, colOf, rowOf, kAt, inGrid, isRockK, solidAt, rockAt, isAir, around, footprint, isFix, specOf,
    createMatch, step, spend, addRoom, addCrew, checkPlace, checkFix, checkPlan, placePlan, cancelPlan, aiShore, AI_TECH, AI_SCRIPT, AI_LATE, aiWant, aiRaid, DOCTRINES, DOCTRINE_MIX, doctrineHash, doctrineOf, gunsWanted, bonusOf, ARRIVE, DECOY_FADE, DECOY_FLOOR, targetWeight, digMul, raiderTarget, sentryCount, damageCell, hitCell, shieldFor, gunType, counterDefence, blimpFlak, stunRoom, igniteRoom, conditions, firstSolid, planById, planNeeds, demolish, removeFix, setMark,
    snagWreck, AUTO_REACH, CLICK_REACH, aiSlot, cellX, cellAt, roomRect, roomCentre, muzzle, crewPos, canSee, exposedRoom, breachCell, reachSet, resolveTarget,
    fixType, fixHolds, crewOnLadder, movePlan, planQueue, setFix,
    hangs, held, footing, breached, autopilot, serialise, restore, spawnRaider, launchBlimp, whyNoRaid, raidSite, boarders, blimpEta, BLIMP, RAIDER_DIG, setGarrison, garrisonMax, workerCount, soldierCount, barracksFor, SOLDIER_HP, maxHp, VET_HP, yardFor, roomDist, EV_FIRST, EV_EVERY, EV_KINDS, BASE_WARN, QUAKE_TIME, QUAKE_MUL, STORM_TIME, STORM_EVERY, sensorFor, WARD_BELOW, REPAIR_RATE, REPAIR_COST, SOLDIER_HIT, RAIDER_HP, RAIDER_HIT, DRILL_TIME, KIT, DRAFT_MIN, veinsTouching, structure, digSafe, planStands, homeField, field, pathTo, walkGraph, reinfMax, reinfArmour, invTotal, genOf, galRow, galEnd, farBehind, coreShare, waterLeft, waterSource, bridgeCells, BRIDGE_MAX, repairFree, REPAIR_KEEP, EASE_FIRE, THIRST, HUNGER,
  };
})(typeof window !== 'undefined' ? (window.WorkGames = window.WorkGames || {}) : (globalThis.WorkGames = globalThis.WorkGames || {}));
