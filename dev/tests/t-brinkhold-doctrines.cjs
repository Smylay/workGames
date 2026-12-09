// Brinkhold's AI doctrines (stage E2a), headless in Node: the framework, the Rusher and the Raider.
//   A doctrine is a style the AI can play, chosen with `createMatch({ doctrine })`. Without the option every AI plays the standard AI,
//   exactly as before: no doctrine is stored or saved. A doctrine only overlays the standard AI: its own research order (the standard
//   order follows), a few numbers (guns wanted, the raid and the garrison) and one hook of extra wishes before the general growth.
//   `doctrine: 'mix'` picks one per AI side from a hash of the seed and the side, never from the match's own random stream. A save
//   holds the doctrines (only when there are any) and a restored match plays on with them.
// Each rule has a check that fails with it taken out.
require('../../games/brinkhold/sim.js');
const B = globalThis.WorkGames.brinkhold;

function check(ok, msg) {
  if (!ok) {
    console.error(`[brinkhold-doctrines] FAIL: ${msg}`);
    process.exit(1);
  }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const idxs = (c, r) => r * B.GW + c;
function run(M, secs, on) {
  for (let t = 0; t < secs; t += 1 / 30) {
    B.step(M, 1 / 30);
    if (on) on(M);
    M.events.length = 0;
  }
}
const built = (r) => {
  r.build = 0;
  r.built = true;
  return r;
};

// ---- the data
{
  check(same(Object.keys(B.DOCTRINES), ['rusher', 'raider']), `the doctrines should be the rusher and the raider (${Object.keys(B.DOCTRINES)})`);
  check(same(B.DOCTRINE_MIX, ['standard', 'rusher', 'raider']), `a mix should draw from the standard AI and the two doctrines (${B.DOCTRINE_MIX})`);
  check(B.DOCTRINES.rusher.name === 'Rusher' && B.DOCTRINES.raider.name === 'Raider', 'the doctrines should be called Rusher and Raider (the results card shows the name)');
  for (const [id, d] of Object.entries(B.DOCTRINES)) {
    check(d.name && d.text && Array.isArray(d.order), `${id} should have a name, a text and a research order`);
    check(new Set(d.order).size === d.order.length, `${id}'s research order should name no node twice`);
    check(B.AI_TECH.every((n) => d.order.includes(n)), `${id}'s order should still reach every node the standard AI researches`);
    check(d.order.every((n) => B.TECH[n]), `${id}'s order should name only real nodes`);
    check(d.order.every((n) => B.AI_TECH.includes(n)), `${id} should not research a node the standard AI leaves to the player (${d.order.filter((n) => !B.AI_TECH.includes(n))})`);
  }
}

// ---- no option, no doctrine: the standard AI, nothing stored or saved
{
  const M = B.createMatch({ seed: 7, diff: 'normal', ai: [1] });
  check(M.doctrine === null, 'a match made without the option should have no doctrine');
  check(M.sides[1].ai.doc === null, 'and its AI should play none');
  check(!('doctrine' in B.serialise(M)), 'and a save of it should not mention one');
  check(B.doctrineOf(M, 1) === null && B.doctrineOf(M, 0) === null, 'doctrineOf should say none for both sides');
  const F = M.sides[1];
  const order = [];
  for (let k = 0; k < 6; k++) {
    const id = B.nextTech(F);
    order.push(id);
    F.tech[id] = true;
  }
  check(same(order, ['bracing', 'geoplants', 'drill', 'smelting', 'armoury', 'howitzers']), `the standard AI should research in its own order (${order})`);
  for (const d of ['standard', 'bogus', '', null, false, 'constructor', '__proto__', 'toString']) {
    const m = B.createMatch({ seed: 7, ai: [1], doctrine: d });
    check(m.doctrine === null && m.sides[1].ai.doc === null, `"${d}" should name no doctrine`);
  }
}

// ---- naming one: every AI side, or each side its own, and never a hold the player runs
{
  const M = B.createMatch({ seed: 7, ai: [0, 1], doctrine: 'rusher' });
  check(same(M.doctrine, ['rusher', 'rusher']), `a name should apply to every AI side (${M.doctrine})`);
  check(M.sides[0].ai.doc === B.DOCTRINES.rusher && M.sides[1].ai.doc === B.DOCTRINES.rusher, 'and each AI should hold it');
  const N = B.createMatch({ seed: 7, ai: [1], doctrine: 'rusher' });
  check(same(N.doctrine, [null, 'rusher']), `the player's side should never get one (${N.doctrine})`);
  check(N.sides[0].ai === undefined || !N.sides[0].ai, 'and has no AI to hold it');
  const P = B.createMatch({ seed: 7, ai: [0, 1], doctrine: ['raider', null] });
  check(same(P.doctrine, ['raider', null]), `a list should name each side's own (${P.doctrine})`);
  check(P.sides[0].ai.doc === B.DOCTRINES.raider && P.sides[1].ai.doc === null, 'and each AI should hold its own');
  const Q = B.createMatch({ seed: 7, ai: [1], doctrine: ['rusher', 'raider'] });
  check(same(Q.doctrine, [null, 'raider']), `a list should not give a doctrine to a side the player runs (${Q.doctrine})`);
  const A = B.createMatch({ seed: 7, ai: [], doctrine: ['raider', null] });
  check(A.doctrine === null, 'a doctrine for a hold with no AI should be dropped');
}

// ---- 'mix': a hash of the seed and the side, pinned
{
  const want = {
    1: ['rusher', 'raider'], 2: null, 3: null, 4: null, 5: [null, 'rusher'], 6: [null, 'rusher'],
    7: ['raider', 'rusher'], 8: ['rusher', null], 9: ['raider', null], 10: [null, 'rusher'], 11: [null, 'rusher'], 12: [null, 'raider'],
  };
  for (const [seed, names] of Object.entries(want)) {
    const M = B.createMatch({ seed: +seed, ai: [0, 1], doctrine: 'mix' });
    check(same(M.doctrine, names), `'mix' on seed ${seed} should pick ${JSON.stringify(names)} (${JSON.stringify(M.doctrine)})`);
  }
  // a side's pick depends on the seed and that side alone
  for (const seed of [1, 5, 7, 12, 40]) {
    const both = B.createMatch({ seed, ai: [0, 1], doctrine: 'mix' });
    const one = B.createMatch({ seed, ai: [1], doctrine: 'mix' });
    check((both.doctrine && both.doctrine[1]) === (one.doctrine && one.doctrine[1]), `side 1's pick should not depend on whether side 0 is an AI (seed ${seed})`);
  }
  // all three styles turn up, each about a third of the time, on both sides
  const tally = [{}, {}];
  for (let seed = 1; seed <= 90; seed++) {
    const M = B.createMatch({ seed, ai: [0, 1], doctrine: 'mix' });
    for (const s of [0, 1]) {
      const k = (M.doctrine && M.doctrine[s]) || 'standard';
      tally[s][k] = (tally[s][k] || 0) + 1;
    }
  }
  for (const s of [0, 1]) for (const k of B.DOCTRINE_MIX) check(tally[s][k] >= 18 && tally[s][k] <= 42, `side ${s} should get ${k} about a third of 90 seeds (${JSON.stringify(tally[s])})`);
  check(B.doctrineHash(7, 0) !== B.doctrineHash(7, 1) && B.doctrineHash(7, 0) !== B.doctrineHash(8, 0), 'the hash should depend on the seed and the side');
  check(B.doctrineHash(7, 1) === B.doctrineHash(7, 1), 'and be the same every time');
  // choosing one draws nothing from the match's own random numbers, and 'standard' plays exactly like no option
  const a = B.createMatch({ seed: 9, ai: [0, 1] });
  const b = B.createMatch({ seed: 9, ai: [0, 1], doctrine: 'standard' });
  const c = B.createMatch({ seed: 9, ai: [0, 1], doctrine: 'mix' });
  check(a.rs === b.rs && a.rs === c.rs, 'choosing a doctrine should leave the match random stream as it was');
  run(a, 90);
  run(b, 90);
  check(JSON.stringify(B.serialise(a)) === JSON.stringify(B.serialise(b)), 'a match told "standard" should play out exactly as one told nothing');
}

// ---- research: the doctrine's nodes first, then the standard order
{
  const order = (doc, n, raided) => {
    const M = B.createMatch({ seed: 7, ai: [1], doctrine: doc });
    const F = M.sides[1];
    F.stats.raided = raided || 0;
    const out = [];
    for (let k = 0; k < n; k++) {
      const id = B.nextTech(F);
      out.push(id);
      F.tech[id] = true;
    }
    return out;
  };
  check(same(order('rusher', 9), ['howitzers', 'twinguns', 'smelting', 'armoury', 'mortars', 'bracing', 'missilery', 'guidance', 'geoplants']), `the Rusher should research its guns first (${order('rusher', 9)})`);
  check(same(order('raider', 5), ['drill', 'airships', 'bracing', 'geoplants', 'smelting']), `the Raider should research the drill and airships first (${order('raider', 5)})`);
  check(order('rusher', 12)[9] === 'drill', `after its own nodes the Rusher should fall back to the standard order (${order('rusher', 12)})`);
  // every node the standard AI researches is reached in the end
  for (const doc of ['rusher', 'raider']) {
    const got = new Set(order(doc, 80));
    for (const id of B.AI_TECH) check(got.has(id), `${doc} should reach ${id} in the end`);
  }
  // a raided AI still drills first, whatever its order
  check(order('rusher', 1, 1)[0] === 'drill', 'a raided Rusher should still take the drill first');
}

// ---- the knobs: guns wanted, pinned
{
  const std = [[-300, 0], [-241, 0], [-240, 2], [0, 2], [199, 2], [200, 3], [399, 3], [400, 4], [2400, 14], [5000, 14]];
  for (const [t, n] of std) check(B.gunsWanted(null, t) === n, `the standard AI should want ${n} guns ${t} s into the war (${B.gunsWanted(null, t)})`);
  const rush = [[-361, 0], [-360, 3], [0, 3], [149, 3], [150, 4], [300, 5], [1950, 16], [3000, 16]];
  for (const [t, n] of rush) check(B.gunsWanted(B.DOCTRINES.rusher, t) === n, `the Rusher should want ${n} guns ${t} s into the war (${B.gunsWanted(B.DOCTRINES.rusher, t)})`);
  const raid = [[-241, 0], [-240, 2], [259, 2], [260, 3], [2080, 10], [4000, 10]];
  for (const [t, n] of raid) check(B.gunsWanted(B.DOCTRINES.raider, t) === n, `the Raider should want ${n} guns ${t} s into the war (${B.gunsWanted(B.DOCTRINES.raider, t)})`);
}

// ---- the Raider's own wish: a Barracks as soon as the hold has hands, a second once it is big
{
  const rules = B.DOCTRINES.raider.rules;
  const ctx = (crew, barracks, ok, tech) => ({ F: { tech: tech ? { airships: true } : {} }, crew, cnt: (t) => (t === 'barracks' ? barracks : 0), ok: () => ok });
  check(rules(ctx(8, 0, true)) === 'barracks', 'the Raider should want a Barracks once it has 8 hands');
  check(rules(ctx(7, 0, true)) === null, 'but not with 7');
  check(rules(ctx(8, 0, false)) === null, 'nor while it cannot have one (not researched, or just refused)');
  check(rules(ctx(30, 1, true, false)) === null, 'a second needs the airships research');
  check(rules(ctx(17, 1, true, true)) === null, 'and 18 hands');
  check(rules(ctx(18, 1, true, true)) === 'barracks', 'with both it should want a second');
  check(rules(ctx(18, 1, false, true)) === null, 'but not while it cannot have one');
  check(rules(ctx(60, 2, true, true)) === null, 'and never a third');
  check(B.DOCTRINES.rusher.rules === undefined, 'the Rusher has no wishes of its own besides its guns');
}

// ---- the hook: a doctrine's wish comes before the general growth, with what it needs to judge by
{
  const wants = (doc) => {
    const M = B.createMatch({ seed: 7, diff: 'normal', ai: [1], ceasefire: 0 });
    const F = M.sides[1];
    B.grantTech(F, 'all');
    F.byId.get(F.coreId).inv.crystal = 10;
    F.totals.crystal = 10; // the AI reads the totals, which a step would recount
    M.time = M.warAt + 100; // the war has begun: the flak rule, the last before the growth script, wants a point
    F.ai.doc = doc;
    const not = new Set();
    const out = [];
    for (let k = 0; k < 40; k++) {
      const w = B.aiWant(M, F, not);
      if (!w) break;
      out.push(w);
      not.add(w);
    }
    return out;
  };
  let seen = null;
  const probe = {
    rules: (c) => {
      seen = Object.keys(c).sort().join();
      return 'vault';
    },
  };
  const withHook = wants(probe);
  check(withHook.includes('vault'), `a doctrine's rules should be asked and its wish heard (${withHook})`);
  check(!wants(null).includes('vault'), 'and the standard AI should never want one');
  check(seen === 'F,M,beds,big,cnt,crew,mouths,net,ok,t,warT', `the rules should be given what the AI judges by (${seen})`);
  // it comes after the survival, war and shell rules and exactly where the growth script would start: what the standard AI wants before
  // that point comes first, and the standard AI's next want is a growth script entry
  const std = wants(null);
  check(withHook[0] === 'foundry' && std[0] === 'foundry', 'survival should still come before any doctrine');
  const at = withHook.indexOf('vault');
  check(at > 0 && at < std.length, `the doctrine's wish should come before the standard AI has run out of wishes (${at} of ${std.length})`);
  check(same(withHook.slice(0, at), std.slice(0, at)), `everything before the wish should be what the standard AI wants first (${withHook.slice(0, at)} against ${std.slice(0, at)})`);
  check(B.AI_SCRIPT.some(([type]) => type === std[at]), `and the standard AI's next want should be the growth script's (${std[at]})`);
  check(std.includes('flak') && std.indexOf('flak') < at, `after the flak rule, which comes last before the growth script (${std})`);
  check(wants({ rules: () => null }).join() === std.join(), 'a hook with no wish should change nothing');
  check(wants({}).join() === std.join(), 'and a doctrine with no hook should change nothing');
}

// ---- the Raider raids on thinner odds: a party of three against four defenders it would not have gone for as the standard AI
{
  const raids = (doc, defenders, flakN, soldiers = 8, alloy = 0) => {
    // with `alloy`: no stepping, just the AI's raid decision on the spot with its stores' total set to exactly that much
    const M = B.createMatch({ seed: 7, diff: 'normal', ai: [0], ceasefire: 0, doctrine: [doc, null] });
    for (const side of [0, 1]) {
      const F = M.sides[side];
      const core = F.byId.get(F.coreId);
      core.inv = { water: 400, food: 400, ore: 0, alloy: 400, shells: 60, missiles: 0, crystal: 30 };
      B.grantTech(F, 'all');
      while (F.crew.length < 20) B.addCrew(F, core.c, core.r + 1);
      const g = F.gal0;
      for (let r = g; r <= g + 1; r++) for (let c = 0; c <= F.shaft - 1; c++) F.kind[idxs(c, r)] = B.OPEN;
      for (const c of [3, 8]) {
        for (let r = g; r <= g + 1; r++) {
          F.fix[idxs(c, r)] = B.BEAM;
          F.fixHp[idxs(c, r)] = B.FIX.beam.hp;
        }
      }
      F.ver++;
      F.structDirty = true;
      F.walkDirty = true;
    }
    run(M, 2);
    const A = M.sides[0];
    const D = M.sides[1];
    B.addRoom(A, 'barracks', 0, A.gal0);
    B.addRoom(D, 'barracks', 0, D.gal0);
    run(M, 2);
    for (const cr of A.crew.slice(0, soldiers)) {
      cr.sol = 1;
      cr.hp = B.SOLDIER_HP;
    }
    for (const cr of D.crew.slice(0, defenders)) {
      cr.sol = 1;
      cr.hp = B.SOLDIER_HP;
    }
    for (let k = 0; k < (flakN || 0); k++) built(B.addRoom(D, 'flak', D.landEdge - 1 - 2 * k, B.SKY - 1));
    let up = 0;
    let party = 0; // the first blimp's soldiers
    const jumps = []; // each time the AI sets when to look at a raid again: how far ahead, in seconds
    let lastAt = 0;
    const watch = (m) => {
      for (const e of m.events) if (e.t === 'blimpUp' && e.side === 0) up++;
      if (!party) for (const b of m.blimps) if (b.owner === 0) party = b.cargo.length;
      const at = A.ai.raidAt || 0;
      if (at !== lastAt) {
        lastAt = at;
        jumps.push(Math.round((at - m.time) * 10) / 10);
      }
    };
    if (alloy) {
      A.ai.raidAt = 1e9; // let the soldiers walk to the Barracks without the AI raiding on its own
      run(M, 12);
      A.ai.raidAt = 0;
      A.totals.alloy = alloy;
      B.aiRaid(M, A);
      return { up: M.blimps.filter((b) => b.owner === 0).length, party: 0, jumps: [] };
    }
    run(M, 20, watch);
    const core = A.byId.get(A.coreId);
    for (let k = 0; k < 60; k++) {
      run(M, 5, watch);
      core.inv.alloy = Math.max(core.inv.alloy, 400);
    }
    return { up, party, jumps };
  };
  const up = (doc, d, f, n, a) => raids(doc, d, f, n, a).up;
  // defenders: with eight soldiers the party is four either way. The standard AI will not go against 4+2 soldiers, the Raider against 4+3.
  check(up(null, 5) === 1 && up(null, 6) === 0, `the standard AI should go against five defenders and not six (${up(null, 5)}, ${up(null, 6)})`);
  check(up('raider', 6) >= 1 && up('raider', 7) === 0, `the Raider should go against six and not seven (${up('raider', 6)}, ${up('raider', 7)})`);
  // flak: two points put the standard AI off a blimp, three the Raider
  check(up(null, 0, 1) === 1 && up(null, 0, 2) === 0, `one flak point should not put the standard AI off, two should (${up(null, 0, 1)}, ${up(null, 0, 2)})`);
  check(up('raider', 0, 2) >= 1 && up('raider', 0, 3) === 0, `two should not put the Raider off, three should (${up('raider', 0, 2)}, ${up('raider', 0, 3)})`);
  // the party: one of the soldiers is never free at the Barracks. The standard AI keeps two home, the Raider one.
  check(raids(null, 0, 0, 5).party === 2 && raids(null, 0, 0, 6).party === 3, `the standard AI should send two soldiers of five and three of six (${raids(null, 0, 0, 5).party}, ${raids(null, 0, 0, 6).party})`);
  check(raids('raider', 0, 0, 5).party === 3 && raids('raider', 0, 0, 6).party === 4, `the Raider one more: three of five and four of six (${raids('raider', 0, 0, 5).party}, ${raids('raider', 0, 0, 6).party})`);
  // when it looks again: after a hold-off the standard AI waits 60 s and the Raider 40; after a launch 420 and 240
  check(raids(null, 0, 2).jumps[0] === 60 && raids('raider', 0, 3).jumps[0] === 40, `a held-off raid should be looked at again in 60 s (standard) or 40 s (Raider): ${raids(null, 0, 2).jumps}, ${raids('raider', 0, 3).jumps}`);
  check(raids(null, 0).jumps[0] === 420 && raids('raider', 0).jumps[0] === 240, `and the next blimp after a launch should be 420 s off, or 240 s for the Raider: ${raids(null, 0).jumps}, ${raids('raider', 0).jumps}`);
  // alloy: a blimp costs 60, and the standard AI wants 120 more in the stores, the Raider 80
  check(up(null, 0, 0, 8, 179) === 0 && up(null, 0, 0, 8, 180) >= 1, `the standard AI should want 60 + 120 alloy for a blimp (${up(null, 0, 0, 8, 179)}, ${up(null, 0, 0, 8, 180)})`);
  check(up('raider', 0, 0, 8, 139) === 0 && up('raider', 0, 0, 8, 140) >= 1, `and the Raider 60 + 80 (${up('raider', 0, 0, 8, 139)}, ${up('raider', 0, 0, 8, 140)})`);
  // and it goes again sooner: 240 s between blimps against 420 (the window is 320 s)
  check(up(null, 0) === 1 && up('raider', 0) === 2, `the Raider should send a second blimp in the time the standard AI sends one (${up(null, 0)}, ${up('raider', 0)})`);
}

// ---- the garrison: soldiers wanted by the workers, and shells kept back for their kit
{
  const hold = (doc, workers, raided) => {
    const M = B.createMatch({ seed: 7, diff: 'normal', ai: [1], ceasefire: 0, doctrine: [null, doc] });
    const F = M.sides[1];
    const core = F.byId.get(F.coreId);
    core.inv = { water: 400, food: 400, ore: 0, alloy: 400, shells: 60, missiles: 0, crystal: 30 };
    B.grantTech(F, 'all');
    while (F.crew.length < workers) B.addCrew(F, core.c, core.r + 1);
    const g = F.gal0;
    for (let r = g; r <= g + 1; r++) for (let c = 0; c <= F.shaft - 1; c++) F.kind[idxs(c, r)] = B.OPEN;
    F.ver++;
    F.structDirty = true;
    F.walkDirty = true;
    run(M, 3);
    built(B.addRoom(F, 'barracks', 0, g));
    F.stats.raided = raided;
    run(M, 3);
    return { garrison: F.garrison, floor: F.shellFloor };
  };
  const table = [
    [null, 24, 0, 2, 0], ['raider', 24, 0, 3, 12],
    [null, 60, 0, 5, 0], ['raider', 60, 0, 8, 32],
    [null, 100, 0, 8, 0], ['raider', 100, 0, 10, 40],
    [null, 24, 3, 4, 16], ['raider', 24, 3, 5, 20],
    [null, 120, 0, 8, 0], // the standard AI's cap is 8 soldiers however many workers
    [null, 6, 0, 0, 0], // and it wants none from a hold this small
    ['raider', 10, 0, 3, 12], // while the Raider wants at least three
  ];
  for (const [doc, workers, raided, garrison, floor] of table) {
    const h = hold(doc, workers, raided);
    check(h.garrison === garrison && h.floor === floor, `${doc || 'standard'} with ${workers} workers, raided ${raided} times, should want ${garrison} soldiers and keep ${floor} shells for their kits (${JSON.stringify(h)})`);
  }
}

// ---- guns: the AI asks for another gun by the doctrine's schedule
{
  const wantsGun = (doc, secsIntoWar) => {
    const M = B.createMatch({ seed: 7, diff: 'normal', ai: [1], ceasefire: 0 });
    const F = M.sides[1];
    const core = F.byId.get(F.coreId);
    core.inv = { water: 400, food: 400, ore: 0, alloy: 900, shells: 100, missiles: 0, crystal: 30 };
    B.grantTech(F, 'all');
    const g = F.gal0;
    for (let r = g; r <= g + 1; r++) for (let c = 0; c <= F.shaft - 1; c++) F.kind[idxs(c, r)] = B.OPEN;
    F.ver++;
    F.structDirty = true;
    F.walkDirty = true;
    run(M, 2);
    built(B.addRoom(F, 'autocannon', 3, g));
    built(B.addRoom(F, 'autocannon', 5, g));
    F.ai.doc = doc;
    M.time = M.warAt + secsIntoWar;
    const not = new Set();
    for (let k = 0; k < 40; k++) {
      const w = B.aiWant(M, F, not);
      if (!w) return false;
      if (B.ROOMS[w] && B.ROOMS[w].cat === 'weapons') return true;
      not.add(w);
    }
    return false;
  };
  // with two guns up the standard AI wants a third at 200 s into the war and not before; the Rusher wants one from the start
  check(!wantsGun(null, 100) && wantsGun(null, 220), `the standard AI with two guns should want a third 200 s into the war and not at 100 (${wantsGun(null, 100)}, ${wantsGun(null, 220)})`);
  check(wantsGun(B.DOCTRINES.rusher, 100), 'the Rusher with two guns should want a third at 100 s');
  check(!wantsGun(B.DOCTRINES.raider, 220) && wantsGun(B.DOCTRINES.raider, 270), `the Raider should want it only at 260 s (${wantsGun(B.DOCTRINES.raider, 220)}, ${wantsGun(B.DOCTRINES.raider, 270)})`);
  check(!wantsGun({ guns: { base: 2, max: 2 } }, 5000), 'a doctrine that caps the guns at two should be obeyed');
}

// ---- the player's hold, handed to the AI, plays the style its side was given
{
  const M = B.createMatch({ seed: 7, ai: [1] });
  M.doctrine = ['rusher', null];
  B.autopilot(M, 0);
  check(M.sides[0].ai && M.sides[0].ai.doc === B.DOCTRINES.rusher, 'autopilot should give the hold the style its side was given');
  const N = B.createMatch({ seed: 7, ai: [1] });
  B.autopilot(N, 0);
  check(N.sides[0].ai && N.sides[0].ai.doc === null, 'and the standard AI when it was given none');
}

// ---- saves: the doctrines are kept, only when there are any
{
  const M = B.createMatch({ seed: 5, diff: 'normal', ai: [0, 1], doctrine: ['raider', 'rusher'] });
  run(M, 30);
  const save = JSON.parse(JSON.stringify(B.serialise(M)));
  check(same(save.doctrine, ['raider', 'rusher']), `a save should hold the doctrines (${JSON.stringify(save.doctrine)})`);
  check(save.doctrine !== M.doctrine && B.serialise(M).doctrine !== M.doctrine, 'a save should hold a copy of the doctrines, not the match\'s own list');
  const R = B.restore(save);
  check(same(R.doctrine, ['raider', 'rusher']), 'a restored match should have them');
  check(R.sides[0].ai.doc === B.DOCTRINES.raider && R.sides[1].ai.doc === B.DOCTRINES.rusher, 'and its AIs should play them');
  const one = B.createMatch({ seed: 5, ai: [1], doctrine: 'rusher' });
  const R1 = B.restore(JSON.parse(JSON.stringify(B.serialise(one))));
  check(same(R1.doctrine, [null, 'rusher']) && R1.sides[1].ai.doc === B.DOCTRINES.rusher && !R1.sides[0].ai, 'a one-AI siege should come back the same');
  // an old save, or one from a build that knew another doctrine, plays the standard AI
  const old = JSON.parse(JSON.stringify(B.serialise(B.createMatch({ seed: 5, ai: [1] }))));
  check(!('doctrine' in old), 'a siege with no doctrine should save none');
  const O = B.restore(old);
  check(O.doctrine === null && O.sides[1].ai.doc === null, 'a save with none should come back with none');
  old.doctrine = [null, 'turtle-of-the-future'];
  const U = B.restore(old);
  check(U.doctrine === null && U.sides[1].ai.doc === null, 'and a name this build does not know should mean the standard AI');
  // the restored match plays on the same way as the original
  const live = B.createMatch({ seed: 11, diff: 'normal', ai: [1], doctrine: 'rusher' });
  run(live, 20);
  const cp = B.restore(JSON.parse(JSON.stringify(B.serialise(live))));
  check(cp.sides[1].ai.doc === B.DOCTRINES.rusher, 'a restored siege should still be playing the Rusher');
}

console.log('[brinkhold-doctrines] ok');
