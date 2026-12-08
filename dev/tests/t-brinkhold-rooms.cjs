// Brinkhold's bunker rooms, headless in Node: the catalogue has real variety of size, each big room does its job
// through the normal crew and hauling code, and the roof rule behind "four cells wide" holds.
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-rooms] FAIL: ${msg}`);
    process.exit(1);
  }
}
const idx = (c, r) => r * B.GW + c;
const stepFor = (M, secs) => {
  for (let t = 0; t < secs; t += 1 / 30) {
    B.step(M, 1 / 30);
    M.events.length = 0;
  }
};
const weakCount = (F) => Array.from(F.weak).reduce((a, b) => a + b, 0);
const NEW = ['barracks', 'hydro', 'fogcol', 'geoplant', 'reactor', 'vault', 'smelter', 'armoury', 'institute', 'bulkhead'];

// ---- the catalogue: sizes beyond 2x2, some tier 1 so they show from the start, the rest behind research
{
  const shape = (t) => `${B.ROOMS[t].w}x${B.ROOMS[t].h}`;
  const shapes = new Set(Object.keys(B.ROOMS).map(shape));
  check(shapes.size >= 9, `the catalogue should have at least 9 different room shapes, it has ${shapes.size}: ${[...shapes].join(' ')}`);
  for (const want of ['4x2', '3x2', '3x3', '2x3', '1x3']) check(shapes.has(want), `there should be a ${want} room`);
  check(Math.max(...Object.keys(B.ROOMS).map((t) => B.ROOMS[t].w * B.ROOMS[t].h)) >= 9, 'the biggest room should cover at least 9 cells');
  for (const t of NEW) {
    const s = B.ROOMS[t];
    check(s && s.name && s.text && s.cost && s.cost.alloy > 0 && ['life', 'industry', 'defence'].includes(s.cat), `${t} is missing its name, text, cost or category`);
    check(B.ORDER.includes(t) && B.BUILDABLE.includes(t), `${t} is not in the build order`);
  }
  const M = B.createMatch({ seed: 7, diff: 'normal', ai: [] });
  const F = M.sides[0];
  // Research is the only thing hiding a room, and it says which node opens it. Every bunker room sits behind a node.
  for (const t of NEW) {
    check(B.TECH_OF[t], `${t} should be opened by a research node`);
    const why = scan(F, t);
    check(why.refused && /Needs research: /.test(why.refused), `${t} before its research should say so, not: ${JSON.stringify(why)}`);
  }
  B.grantTech(F, 'all');
  for (const t of NEW) {
    const why = scan(F, t);
    check(why.ok, `${t} should be placeable somewhere once research is done: ${JSON.stringify(why)}`);
  }
}
/** Is there any cell where this room may be planned (digging allowed)? Otherwise why the last try was refused. */
function scan(F, type) {
  const s = B.ROOMS[type];
  let refused = '';
  for (let r = 0; r + s.h <= B.GH; r++) {
    for (let c = 0; c + s.w <= B.GW; c++) {
      const chk = B.checkPlan(F, type, c, r);
      if (chk.ok) return { ok: true, c, r };
      refused = chk.why;
    }
  }
  return { ok: false, refused };
}

// ---- four cells wide is what bare rock holds: two cells each side of a pillar, and a wall is a pillar
{
  const M = B.createMatch({ seed: 7, diff: 'easy', ai: [], ceasefire: 99999 });
  const F = M.sides[0];
  const r0 = F.gal0 + 6;
  const dig = (c0, w) => {
    for (let r = r0; r < r0 + 2; r++) for (let c = c0; c < c0 + w; c++) F.kind[idx(c, r)] = B.OPEN;
    F.ver++;
    F.structDirty = true;
    stepFor(M, 1);
  };
  dig(8, 4);
  check(weakCount(F) === 0, `a 4x2 cavity in solid rock should hold with no beam (${weakCount(F)} unheld cells)`);
  dig(12, 1);
  check(weakCount(F) > 0, 'a cavity five cells wide should need a beam, so the "four wide" rule says something');
}

// ---- each big room works through the normal crew, hauling and power code.
// A band of hall is carved to the left of the shaft, propped with beams, joined to the first hall; the room is
// added built and the crew and haulers do the rest.
function hold(rows, opts = {}) {
  const M = B.createMatch({ seed: 7, diff: 'easy', ai: [], ceasefire: 99999 });
  const F = M.sides[0];
  const core = F.byId.get(F.coreId);
  // Stores are shared and the core holds 400 in all: start under that, or haulers have nowhere to put what the works make.
  core.inv = { water: 60, food: 60, ore: 0, alloy: 100, shells: 0, missiles: 0, crystal: 10, ...(opts.inv || {}) };
  B.grantTech(F, opts.tech || 'all');
  while (F.crew.length < (opts.crew || 8)) B.addCrew(F, core.c, core.r + 1); // more hands than the start gives, so a 3-crew reactor and its neighbours all get staffed
  const top = F.gal0 + 2 - rows; // the hall's floor row stays gal0 + 1, so it joins the first hall
  const c1 = F.shaft - 1;
  for (let r = top; r <= F.gal0 + 1; r++) for (let c = 0; c <= c1; c++) F.kind[idx(c, r)] = B.OPEN;
  const beamCols = [3, 8];
  for (const c of beamCols) {
    for (let r = top; r <= F.gal0 + 1; r++) {
      F.fix[idx(c, r)] = B.BEAM;
      F.fixHp[idx(c, r)] = B.FIX.beam.hp;
    }
  }
  if (top < F.gal0) for (let r = top; r < F.gal0; r++) for (const c of [F.shaft - 2]) { F.fix[idx(c, r)] = B.BEAM; F.fixHp[idx(c, r)] = B.FIX.beam.hp; }
  F.ver++;
  F.structDirty = true;
  stepFor(M, 2);
  return { M, F, core, floor: F.gal0 + 1 };
}
const put = (h, type, c) => B.addRoom(h.F, type, c, h.floor + 1 - B.ROOMS[type].h);

/** Items made per second added up over `secs` of play, from the sim's own production figure. */
function produced(h, item, secs) {
  let n = 0;
  for (let t = 0; t < secs; t += 1 / 30) {
    B.step(h.M, 1 / 30);
    n += (h.F.prod[item] || 0) / 30;
    h.M.events.length = 0;
  }
  return n;
}

// beds
{
  const h = hold(2);
  stepFor(h.M, 2);
  const beds0 = h.F.beds;
  const room = put(h, 'barracks', 5);
  stepFor(h.M, 3);
  check(h.F.beds === beds0 + 12, `a barracks should add twelve beds (${beds0} -> ${h.F.beds})`);
  check(weakCount(h.F) === 0, `the barracks hall should be held up (${weakCount(h.F)} unheld cells)`);
  check(room.w === 4 && room.h === 2, 'the barracks should be 4x2');
}

// power: a plant and a reactor each get every hand they need and add their power. The smelter and foundry beside
// them want more power than the core makes, so the allocator staffs the generator.
for (const type of ['geoplant', 'reactor']) {
  const h = hold(B.ROOMS[type].h, { crew: 14 });
  const base = 8; // the core's own power
  const gen = put(h, type, 0);
  const smelter = put(h, 'smelter', 3);
  const foundry = put(h, 'foundry', 7);
  stepFor(h.M, 60);
  // Crew step away to eat and sleep, so look at the average over a few minutes, not one instant.
  let staff = 0;
  let supply = 0;
  let most = 0;
  let n = 0;
  for (let t = 0; t < 240; t++) {
    stepFor(h.M, 1);
    staff += gen.staff;
    supply += h.F.power.supply;
    most = Math.max(most, gen.here);
    n++;
  }
  check(most === B.ROOMS[type].crew, `the ${type} should get all ${B.ROOMS[type].crew} of its crew at work at once, at most ${most} were`);
  check(staff / n > 0.8, `the ${type} should be staffed nearly all the time (${(staff / n).toFixed(2)})`);
  check(supply / n > base + B.genOf(gen) * 0.8, `the ${type} should add nearly its full ${B.genOf(gen).toFixed(1)} power: ${(supply / n).toFixed(1)} on average`);
  check(smelter.here + foundry.here > 0 || smelter.staff + foundry.staff > 0, 'the rooms the power is for should be staffed too');
}

// works: ore to alloy, alloy to shells, water to food, each hauled in by the crew and carried out again
const held = (F, k) => F.rooms.reduce((a, r) => a + (r.inv[k] || 0), 0);
{
  const h = hold(2, { inv: { ore: 150, alloy: 0 } });
  put(h, 'depot', 0); // shelf space for the alloy
  const room = put(h, 'smelter', 4);
  const alloy0 = held(h.F, 'alloy');
  const made = produced(h, 'alloy', 200);
  console.log(`[brinkhold-rooms] smelter hall: ${made.toFixed(0)} alloy in 200 s`);
  check(made >= 100, `a smelter hall should turn ore into alloy: ${made.toFixed(0)} made in 200 s`);
  check(held(h.F, 'alloy') > alloy0, 'the alloy should end up in the stores');
  check(room.w === 4, 'the smelter hall should be 4 wide');
  // A big room has to earn its space: more output per hand and per unit of power than the small one it replaces.
  const small = B.ROOMS.foundry;
  const big = B.ROOMS.smelter;
  check(big.out.alloy / big.crew > small.out.alloy / small.crew && big.out.alloy / big.power > small.out.alloy / small.power, 'a smelter hall should make more alloy per hand and per power than a foundry');
}
{
  const h = hold(2, { inv: { alloy: 200 } });
  put(h, 'depot', 0);
  put(h, 'armoury', 4);
  const made = produced(h, 'shells', 200);
  console.log(`[brinkhold-rooms] armoury: ${made.toFixed(0)} shells in 200 s`);
  check(made >= 100, `an armoury should press shells from alloy: ${made.toFixed(0)} made in 200 s`);
}
{
  const h = hold(2, { inv: { water: 100, food: 20, alloy: 0 } });
  put(h, 'depot', 0);
  put(h, 'hydro', 4);
  const made = produced(h, 'food', 200);
  console.log(`[brinkhold-rooms] hydroponics hall: ${made.toFixed(0)} food in 200 s`);
  check(made >= 40, `a hydroponics hall should grow food from water: ${made.toFixed(0)} made in 200 s`);
}

// research: an institute out-researches a lab by a wide margin, and burns crystal like one
{
  const rate = (type) => {
    const h = hold(2, { tech: Object.keys(B.TECH).filter((id) => B.TECH[id].legacy <= 2), inv: { crystal: 40, water: 30, food: 30, alloy: 0 } });
    B.setProject(h.F, 'siege'); // a node that burns crystal
    put(h, type, 4);
    stepFor(h.M, 20);
    // Points researched so far: the nodes done plus what is banked towards the one in hand (the project moves on when one completes).
    const total = () => Object.keys(h.F.tech).reduce((n, id) => n + B.TECH[id].cost, 0) + Object.values(h.F.tprog).reduce((n, v) => n + v, 0);
    const r0 = total();
    const c0 = held(h.F, 'crystal');
    stepFor(h.M, 120);
    return { gain: (total() - r0) / 120, crystal: c0 - held(h.F, 'crystal') };
  };
  const lab = rate('lab');
  const inst = rate('institute');
  check(lab.gain > 1 && inst.gain > 2.3 * lab.gain, `an institute should research at least 2.3 times a lab: ${inst.gain.toFixed(2)} vs ${lab.gain.toFixed(2)} a second`);
  check(inst.crystal > 0, 'an institute researching a crystal node should burn crystal');
}

// storage: a vault is a store the haulers know about; armour: a bulkhead is a wall, not a floor
{
  const h = hold(3);
  const vault = put(h, 'vault', 4);
  stepFor(h.M, 5);
  check(h.F.tasks.stores.includes(vault), 'a vault should be one of the hold\'s stores');
  check(vault.hp === 560 && B.ROOMS.vault.armour >= 5, 'a vault should be tough');
  const wall = put(h, 'bulkhead', 7);
  stepFor(h.M, 5);
  check(wall.hp === 1000 && B.ROOMS.bulkhead.armour === 7, 'a bulkhead should be thick armour');
  check(!h.F.node[idx(7, h.floor)], 'crew should not walk through a bulkhead');
  check(weakCount(h.F) === 0, `the halls should stay held up (${weakCount(h.F)} unheld cells)`);
}

// a fog column hangs on the cliff face and refuses a spot with no open air
{
  const M = B.createMatch({ seed: 7, diff: 'easy', ai: [], ceasefire: 99999 });
  const F = M.sides[0];
  B.grantTech(F, 'all');
  const R = F.gal0 + 4;
  for (let r = R; r < R + 3; r++) F.kind[idx(3, r)] = B.OPEN; // a pocket deep in the rock
  const pocket = B.checkPlace(F, 'fogcol', 3, R);
  check(!pocket.ok && /air/i.test(pocket.why), `a fog column deep in the rock should be refused for want of air: ${JSON.stringify(pocket)}`);
  const edge = F.face[R - B.SKY] - 1;
  let rows = 0;
  for (let r = R; r < R + 3; r++) if (F.face[r - B.SKY] - 1 === edge) rows++;
  for (let r = R; r < R + 3; r++) F.kind[idx(F.face[r - B.SKY] - 1, r)] = B.OPEN;
  // The notch must be in one column for a straight 1x3 to fit; try every column the face gives.
  let spot = null;
  for (let c = edge - 2; c <= edge + 2 && !spot; c++) {
    for (let r = R; r < R + 3 && !spot; r++) if (B.checkPlace(F, 'fogcol', c, r).ok) spot = { c, r };
  }
  check(spot, `a fog column should fit in a notch cut into the cliff face (${rows} aligned rows)`);
  const room = B.addRoom(F, 'fogcol', spot.c, spot.r);
  check(B.canSee(F, room), 'a fog column on the face should see the chasm');
}

// ---- every new room, one at a time, built the way a player builds it: place the blueprint, and the crew dig,
// carry and build. No carving, no addRoom. Nothing is skipped for a spot nobody could finish: the nearest spot
// that placement accepts and the crew can reach must come to a finished room within fifteen minutes.
for (const type of NEW) {
  const M = B.createMatch({ seed: 7, diff: 'easy', ai: [], ceasefire: 99999 });
  const F = M.sides[0];
  const core = F.byId.get(F.coreId);
  B.grantTech(F, 'all');
  core.inv.alloy = 380; // a saved-up player; the reactor costs 300
  core.inv.crystal = 10;
  const s = B.ROOMS[type];
  let from = F.shaft;
  if (s.mount === 'face') {
    // A face room needs a way out to the open air: a tunnel along the hall's floor line to the cliff, propped as the rule asks.
    const row = F.gal0 + 1;
    const faceC = F.face[row - B.SKY];
    for (let c = F.shaft + 6; c < faceC; c++) F.kind[idx(c, row)] = B.OPEN;
    for (let c = F.shaft + 7; c < faceC; c += 4) {
      F.fix[idx(c, row)] = B.BEAM;
      F.fixHp[idx(c, row)] = B.FIX.beam.hp;
    }
    F.ver++;
    F.structDirty = true;
    F.walkDirty = true;
    stepFor(M, 2);
    from = faceC;
  }
  const cands = [];
  for (let r = B.SKY; r + s.h <= B.GH; r++) {
    for (let c = 0; c + s.w <= B.GW; c++) {
      const chk = B.checkPlan(F, type, c, r);
      // Standing on the hall's floor line is where a player puts a room (a tall one then reaches up into rock the crew must dig overhead).
      const onFloor = s.mount === 'face' || r + s.h - 1 === F.gal0 + 1;
      if (chk.ok) cands.push({ c, r, score: (onFloor ? 0 : 100) + chk.cells.length * 10 + Math.abs(c - from) * 0.5 });
    }
  }
  cands.sort((a, b) => a.score - b.score);
  let plan = null;
  for (const cd of cands.slice(0, 400)) {
    const pl = B.placePlan(M, F, type, cd.c, cd.r);
    if (!pl.ok) continue;
    if (B.planStands(F, pl.plan).length) {
      plan = pl.plan;
      break;
    }
    B.cancelPlan(F, pl.plan);
  }
  check(plan, `${type}: no spot the crew could reach (${cands.length} candidates)`);
  let built = null;
  for (let sec = 0; sec < 900 && !built; sec += 5) {
    stepFor(M, 5);
    built = F.rooms.find((r) => r.type === type && r.built);
  }
  check(built, `${type} (${s.w}x${s.h}) placed at ${plan.c},${plan.r} should be finished within 15 minutes; plan: ${JSON.stringify(F.plans.map((p) => [p.type, p.status]))}`);
  check(F.plans.length === 0, `${type}: a blueprint is left over`);
  console.log(`[brinkhold-rooms] ${type} ${s.w}x${s.h} built by the crew at ${built.c},${built.r}`);
}

// ---- a save keeps the new rooms: beds, a vault's shelves and a plant's power come back as they were
{
  const h = hold(2, { crew: 12 });
  const barracks = put(h, 'barracks', 0);
  const plant = put(h, 'geoplant', 4);
  const smelter = put(h, 'smelter', 7);
  stepFor(h.M, 3);
  const vaultHold = hold(3);
  const vault = put(vaultHold, 'vault', 5);
  vault.inv.alloy = 123;
  stepFor(vaultHold.M, 1);
  for (const [name, hd, rooms] of [['barracks hold', h, [barracks, plant, smelter]], ['vault hold', vaultHold, [vault]]]) {
    const back = B.restore(JSON.parse(JSON.stringify(B.serialise(hd.M))));
    const G = back.sides[0];
    check(G.rooms.length === hd.F.rooms.length, `${name}: the room count should survive a save`);
    for (const room of rooms) {
      const r2 = G.rooms.find((r) => r.type === room.type && r.c === room.c && r.r === room.r);
      check(r2 && r2.w === room.w && r2.h === room.h && r2.built === room.built, `${name}: the ${room.type} should come back where it was, the same size`);
    }
    stepFor(back, 3);
    stepFor(hd.M, 3);
    check(G.beds === hd.F.beds, `${name}: beds ${hd.F.beds} -> ${G.beds}`);
    check(Math.abs(G.power.supply - hd.F.power.supply) < 1e-6, `${name}: power supply ${hd.F.power.supply} -> ${G.power.supply}`);
  }
  const back = B.restore(JSON.parse(JSON.stringify(B.serialise(vaultHold.M))));
  const v2 = back.sides[0].rooms.find((r) => r.type === 'vault');
  check(v2 && Math.round(v2.inv.alloy || 0) >= 100, `a vault's shelves should survive a save (${v2 && v2.inv.alloy} of 123 alloy)`);
  check(B.ROOMS.vault.store === 800, 'the vault holds 800');
}

// the AI builds the barracks, the plant and the armoury once it has the research and the alloy (late: 33 to 45 minutes in on Normal)
{
  let seen = new Set();
  for (const seed of [3, 4]) {
    const M = B.createMatch({ seed, diff: 'normal', ai: [0, 1], ceasefire: 99999 });
    stepFor(M, 50 * 60);
    for (const F of M.sides) for (const r of F.rooms) if (r.built && ['barracks', 'geoplant', 'armoury'].includes(r.type)) seen.add(r.type);
  }
  check(seen.size >= 1, `the AI should have built one of the big rooms in 50 minutes, built: ${[...seen].join(', ') || 'none'}`); // which kinds and when shifts with the step size, so only "it does build them" is held to
  console.log(`[brinkhold-rooms] the AI built: ${[...seen].join(', ')}`);
}
console.log('[brinkhold-rooms] ok');
