// Brinkhold's gun feeding, headless in Node.
//   A gun asks to be refilled once half its magazine is gone (or it is down to its last shot), not after every shot, and a
//   refill is fetched from wherever the least walking per round carried is: a full load from a store beats one round off a Shell
//   Works' shelf. Before this, an autocannon in a war asked for one shell after each shot, and about six hands spent the war walking
//   single shells to it (eleven at the busiest) while the store held hundreds. Everything else hauled is fetched as before.
// Each rule has a check that fails with it taken out.
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-hauling] FAIL: ${msg}`);
    process.exit(1);
  }
}
const run = (M, secs, on) => {
  for (let k = 0, n = Math.round(secs * 10); k < n; k++) {
    B.step(M, 0.1);
    if (on) on(M);
    M.events.length = 0;
  }
};

// An AI-built hold 22 minutes in (seed 1 has an autocannon and a Shell Works by then), handed over: neither AI builds or aims any more.
const M = B.createMatch({ seed: 1, diff: 'normal', ai: [0, 1], events: false });
run(M, 22 * 60);
const F = M.sides[0];
F.ai = null;
M.sides[1].ai = null;
const gun = F.rooms.find((r) => r.built && r.type === 'autocannon');
const works = F.rooms.find((r) => r.built && r.type === 'shellworks');
const core = F.byId.get(F.coreId);
check(gun && works, `setup: the hold should have an autocannon and a Shell Works by minute 22 (${F.rooms.map((r) => r.type).join(' ')})`);
const MAG = B.ROOMS.autocannon.mag.shells;
/** Call off every refill on its way to the gun (what was carried is lost). */
const dropRefills = () => {
  for (const cr of F.crew) {
    if (cr.job && cr.job.k === 'haul' && cr.job.room === gun.id) {
      cr.job = null;
      cr.carry = null;
      cr.path = null;
      cr.act = 'idle';
    }
  }
};
const asks = () => F.tasks.requests.find((t) => t.room === gun.id && t.item === 'shells');

// ---- when a gun asks: half its magazine gone, or its last two rounds; with the guns held so nothing fires
{
  const war = M.ceasefire;
  M.ceasefire = 9999;
  const at = (n) => {
    // no refill on its way (a hand on the way counts against what the gun asks for), then a second for it to ask
    dropRefills();
    gun.inv.shells = n;
    run(M, 1);
    gun.inv.shells = n;
    // asked: its request is up, or a hand has already taken it
    return asks() || F.crew.some((cr) => cr.job && cr.job.k === 'haul' && cr.job.room === gun.id);
  };
  check(!at(MAG - 1), 'a gun one shell down should not ask to be refilled');
  check(!at(MAG / 2 + 1), `a gun with ${MAG / 2 + 1} of ${MAG} should not ask yet`);
  check(at(MAG / 2), 'a gun with half its magazine gone should ask to be refilled');
  check(at(0), 'an empty gun should ask to be refilled');
  M.ceasefire = war;
}

/** A hand-built hold: everything researched, the hall west of the shaft carved (two rows, columns 0 to 14, beams at 3 and 8), no AI, no crew. */
function hall() {
  const H = B.createMatch({ seed: 5, diff: 'normal', ai: [], ceasefire: 9999 });
  const G = H.sides[0];
  B.grantTech(G, 'all');
  G.crew = [];
  G.byId.get(G.coreId).inv.shells = 0;
  const g = G.gal0;
  for (let r = g; r <= g + 1; r++) for (let c = 0; c <= G.shaft - 1; c++) G.kind[r * B.GW + c] = B.OPEN;
  for (const c of [3, 8]) {
    for (let r = g; r <= g + 1; r++) {
      G.fix[r * B.GW + c] = B.BEAM;
      G.fixHp[r * B.GW + c] = B.FIX.beam.hp;
    }
  }
  G.ver++;
  G.structDirty = true;
  G.walkDirty = true;
  run(H, 1);
  return { H, G, g };
}
const done = (r) => {
  r.build = 0;
  r.built = true;
  return r;
};

// ---- where a refill comes from: a full load from a depot ten cells off, not one shell off a Shell Works beside the gun
{
  const { H, G, g } = hall();
  const ac = done(B.addRoom(G, 'autocannon', 1, g + 1)); // on the hall's floor, where a hand can reach it
  const sw = done(B.addRoom(G, 'shellworks', 4, g + 1));
  const dp = done(B.addRoom(G, 'depot', 12, g + 1));
  sw.enabled = false; // it makes nothing more while we watch
  sw.inv.shells = 1;
  dp.inv.shells = 200;
  B.addCrew(G, 7, g + 1);
  let job = null;
  run(H, 10, () => {
    if (job) return;
    for (const cr of G.crew) if (cr.job && cr.job.k === 'haul' && cr.job.item === 'shells' && cr.job.room === ac.id) job = { ...cr.job };
  });
  check(job, 'the hand should set out to fill the empty gun');
  check(job.src === dp.id && job.n >= MAG / 2, `the refill should be a full load from the depot, not the Shell Works' one shell beside the gun (${JSON.stringify(job)}, works ${sw.id}, depot ${dp.id})`);
}

// ---- a gun that fires big rounds asks while it still has one shot left: a Bunker Buster (20 rounds, 8 a shot) at 12
{
  const { H, G, g } = hall();
  const bus = done(B.addRoom(G, 'buster', 6, g));
  const s = B.ROOMS.buster;
  check(s.mag.shells === 20 && s.ammo.shells === 8, 'setup: the Bunker Buster holds 20 rounds and fires 8');
  const asked = (n) => {
    bus.inv.shells = n;
    run(H, 0.5);
    bus.inv.shells = n;
    return G.tasks.requests.some((t) => t.room === bus.id && t.item === 'shells');
  };
  check(!asked(20) && !asked(13), 'a Bunker Buster with two shots in it should not ask');
  check(asked(12), 'a Bunker Buster down to its last shot should ask, though half its magazine is not yet gone');
  check(asked(0), 'an empty Bunker Buster should ask');
}

// ---- in a war: the gun keeps firing, and feeding it takes one or two hands, not a crowd
{
  M.ceasefire = 0;
  core.inv.shells = 200;
  const shots0 = F.stats.shots;
  const trips = [];
  const seen = new WeakSet();
  let hands = 0;
  let peak = 0;
  let ticks = 0;
  run(M, 180, () => {
    let h = 0;
    for (const cr of F.crew) {
      const j = cr.job;
      if (!j || j.k !== 'haul' || j.item !== 'shells' || j.room !== gun.id) continue;
      h++;
      if (!seen.has(j)) {
        seen.add(j);
        trips.push(j.n);
      }
    }
    hands += h;
    peak = Math.max(peak, h);
    ticks++;
    core.inv.shells = Math.max(core.inv.shells || 0, 150); // the store never runs short
  });
  const shots = F.stats.shots - shots0;
  const perTrip = trips.reduce((a, b) => a + b, 0) / Math.max(1, trips.length);
  const mean = hands / ticks;
  console.log(`[brinkhold-hauling] 3 minutes of war: ${shots} shots, ${trips.length} trips of ${perTrip.toFixed(1)} shells, ${mean.toFixed(2)} hands on it (peak ${peak})`);
  // Fed one shell at a time (before), this gun fired 58 times here with six hands walking shells to it, eleven at the busiest;
  // asking at half it fires 52. A little less fire for five hands back.
  check(shots >= 45, `the gun should keep firing (${shots} shots in 3 minutes)`);
  check(perTrip >= 4, `a trip to the gun should carry a load, not a shell (${perTrip.toFixed(1)} a trip)`);
  check(mean <= 2.5 && peak <= 6, `feeding one gun should take a hand or two (mean ${mean.toFixed(2)}, peak ${peak})`);
}
console.log('[brinkhold-hauling] ok');
