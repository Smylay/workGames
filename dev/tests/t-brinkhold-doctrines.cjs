// Brinkhold's AI doctrines (stages E2a and E2b), headless in Node: the framework, the Rusher, the Raider and the Turtle.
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
  check(same(Object.keys(B.DOCTRINES), ['rusher', 'raider', 'turtle']), `the doctrines should be the rusher, the raider and the turtle (${Object.keys(B.DOCTRINES)})`);
  check(same(B.DOCTRINE_MIX, ['standard', 'rusher', 'raider', 'turtle']), `a mix should draw from the standard AI and the three doctrines (${B.DOCTRINE_MIX})`);
  check(B.DOCTRINES.rusher.name === 'Rusher' && B.DOCTRINES.raider.name === 'Raider' && B.DOCTRINES.turtle.name === 'Turtle', 'the doctrines should be called Rusher, Raider and Turtle (the results card shows the name)');
  for (const [id, d] of Object.entries(B.DOCTRINES)) {
    check(d.name && d.text && Array.isArray(d.order), `${id} should have a name, a text and a research order`);
    check(new Set(d.order).size === d.order.length, `${id}'s research order should name no node twice`);
    check(B.AI_TECH.every((n) => d.order.includes(n)), `${id}'s order should still reach every node the standard AI researches`);
    check(d.order.every((n) => B.TECH[n]), `${id}'s order should name only real nodes`);
    const extra = d.order.filter((n) => !B.AI_TECH.includes(n));
    if (id !== 'turtle') check(!extra.length, `${id} should not research a node the standard AI leaves to the player (${extra})`);
    else check(same([...extra].sort(), ['aquifers', 'antidig', 'assembly', 'batteries', 'decoys', 'drones', 'magazines', 'medicine', 'messhalls', 'refining', 'seismics', 'shields', 'veterans'].sort()), `the Turtle should add exactly the nodes of the rooms it builds (${extra})`);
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
    1: ['turtle', 'rusher'], 2: ['raider', 'raider'], 3: ['turtle', 'raider'], 4: ['rusher', null], 5: ['turtle', 'rusher'], 6: [null, 'rusher'],
    7: null, 8: ['turtle', null], 9: ['turtle', 'turtle'], 10: ['turtle', 'turtle'], 11: [null, 'raider'], 12: [null, 'turtle'],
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
  // all four styles turn up, each about a quarter of the time, on both sides
  const tally = [{}, {}];
  for (let seed = 1; seed <= 90; seed++) {
    const M = B.createMatch({ seed, ai: [0, 1], doctrine: 'mix' });
    for (const s of [0, 1]) {
      const k = (M.doctrine && M.doctrine[s]) || 'standard';
      tally[s][k] = (tally[s][k] || 0) + 1;
    }
  }
  for (const s of [0, 1]) for (const k of B.DOCTRINE_MIX) check(tally[s][k] >= 10 && tally[s][k] <= 36, `side ${s} should get ${k} about a quarter of 90 seeds (${JSON.stringify(tally[s])})`);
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
  check(same(order('turtle', 23), ['bracing', 'bulkheads', 'geoplants', 'seismics', 'drill', 'smelting', 'batteries', 'fogcomb', 'aquifers', 'flaktech', 'decoys', 'antidig', 'messhalls', 'hydroponics', 'medicine', 'veterans', 'armoury', 'magazines', 'drones', 'assembly', 'refining', 'reactors', 'shields']), `the Turtle should research its support nodes first (${order('turtle', 23)})`);
  check(order('turtle', 24)[23] === 'howitzers', `and then fall back to the standard order (${order('turtle', 24)[23]})`);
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
  const turtle = [[-241, 0], [-240, 2], [239, 2], [240, 3], [2400, 12], [5000, 12]];
  for (const [t, n] of turtle) check(B.gunsWanted(B.DOCTRINES.turtle, t) === n, `the Turtle should want ${n} guns ${t} s into the war (${B.gunsWanted(B.DOCTRINES.turtle, t)})`);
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
  let fix = null; // the match the last list was made from
  const wants = (doc) => {
    const M = B.createMatch({ seed: 7, diff: 'normal', ai: [1], ceasefire: 0 });
    const F = M.sides[1];
    fix = { M, F };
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
  let ctx = null;
  const probe = {
    rules: (c) => {
      seen = Object.keys(c).sort().join();
      ctx = c;
      return 'vault';
    },
  };
  const withHook = wants(probe);
  const hookMatch = fix;
  check(withHook.includes('vault'), `a doctrine's rules should be asked and its wish heard (${withHook})`);
  check(!wants(null).includes('vault'), 'and the standard AI should never want one');
  check(seen === 'F,M,beds,big,cnt,crew,demand,foe,mouths,net,ok,supply,t,warT', `the rules should be given what the AI judges by (${seen})`);
  // ...and the right values: this hold is a lone core (8 power made, none used, 8 hands and beds), 100 s into the war, the other side being the foe
  const given = (c, m) => `${c.warT} ${c.supply} ${c.demand} ${c.crew} ${c.beds} ${c.mouths} ${c.foe === m.M.sides[0]} ${c.F === m.M.sides[1]} ${c.M === m.M}`;
  check(given(ctx, hookMatch) === '100 8 0 8 8 8 true true true', `the rules should be given this hold's own figures (${given(ctx, hookMatch)})`);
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
  // the earlier hook, `first`: ahead of the war rule (whose first want is the shellworks), with the same view of the hold
  seen = null;
  const early = wants({
    first: (c) => {
      seen = Object.keys(c).sort().join();
      ctx = c;
      return 'vault';
    },
  });
  const earlyMatch = fix;
  const atF = early.indexOf('vault');
  check(atF > 0, `a doctrine's first hook should be asked and its wish heard (${early})`);
  check(same(early.slice(0, atF), std.slice(0, atF)), `everything before it should be what the standard AI wants first (${early.slice(0, atF)} against ${std.slice(0, atF)})`);
  check(std[atF] === 'shellworks', `and the war rule should come right after it (${std[atF]})`);
  check(seen === 'F,M,beds,big,cnt,crew,demand,foe,mouths,net,ok,supply,t,warT', `the first hook should be given the same view as the rules (${seen})`);
  check(given(ctx, earlyMatch) === '100 8 0 8 8 8 true true true', `and the same figures (${given(ctx, earlyMatch)})`);
  check(wants({ first: () => null }).join() === std.join(), 'a first hook with no wish should change nothing');
  check(B.DOCTRINES.rusher.first === undefined && B.DOCTRINES.raider.first === undefined, 'only the Turtle has wishes ahead of the guns');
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
  check(raids('turtle', 0).jumps[0] === 600, `the Turtle should wait 600 s between blimps (${raids('turtle', 0).jumps})`);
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

// ---- the Turtle's wishes, one at a time and then in order
{
  const EARLY = ['seismic'];
  const first = B.DOCTRINES.turtle.first;
  const late = B.DOCTRINES.turtle.rules;
  // the sensor comes from `first` (ahead of the guns), everything else from `rules`; each hook leaves the other's wishes alone
  const rules = (c) => first(c) || late(c);
  const TYPES = ['seismic', 'battery', 'geoplant', 'condenser', 'reclaimer', 'sickbay', 'mess', 'barracks', 'yard', 'foundry', 'assembly', 'magazine', 'drone', 'beacon', 'mesh', 'shieldproj', 'refinery'];
  const guns = (n, extra) => [...Array.from({ length: n }, () => ({ built: true, type: 'autocannon' })), ...(extra || [])];
  /** A Turtle's view of a hold. Every room it could want is already there (9 of each), so no earlier wish can hide the one under test; `o` lowers or sets what a case is about. */
  const ctx = (o = {}) => {
    const counts = Object.assign(Object.fromEntries(TYPES.map((t) => [t, 9])), o.counts);
    return {
      F: { rooms: guns(o.myGuns == null ? 9 : o.myGuns, o.myExtra), stats: { lost: o.lost || 0, raided: o.raided || 0 }, tech: {} },
      foe: { rooms: guns(o.theirGuns || 0, o.theirExtra), tech: o.foeAir ? { airships: true } : {} },
      cnt: (t) => counts[t] || 0,
      ok: (t) => !(o.refuse || []).includes(t),
      t: Object.assign({ ore: 0, crystal: 0 }, o.t),
      crew: o.crew == null ? 60 : o.crew,
      warT: o.warT == null ? -500 : o.warT,
      net: Object.assign({ ore: 0 }, o.net),
      supply: o.supply || 0,
      demand: o.demand || 0,
    };
  };
  const want = (o) => rules(ctx(o));
  check(want() === null && first(ctx()) === null && late(ctx()) === null, `a hold with everything and nothing going on should want nothing from the Turtle (${want()})`);

  // Each wish: [what it is, a hold that wants it, holds that do not].
  const none = (a) => (a == null ? 'nothing' : a);
  const cases = [
    ['seismic', { counts: { seismic: 0 }, crew: 8 }, [['7 hands', { crew: 7 }], ['one already', { counts: { seismic: 1 } }], ['refused', { refuse: ['seismic'] }]]],
    ['battery', { counts: { battery: 0 }, crew: 10 }, [['9 hands', { crew: 9 }], ['no geothermal plant', { counts: { geoplant: 0 } }], ['one already', { counts: { battery: 1 } }], ['refused', { refuse: ['battery'] }]]],
    ['reclaimer', { counts: { reclaimer: 0 }, crew: 10 }, [['9 hands', { crew: 9 }], ['no condenser', { counts: { condenser: 0 } }], ['one already', { counts: { reclaimer: 1 }, crew: 10 }], ['refused', { counts: { reclaimer: 0 }, crew: 10, refuse: ['reclaimer'] }]]],
    ['reclaimer', { counts: { reclaimer: 1 }, crew: 24 }, [['23 hands', { counts: { reclaimer: 1 }, crew: 23 }], ['two already', { counts: { reclaimer: 2 }, crew: 24 }]]],
    ['sickbay', { counts: { sickbay: 0 }, crew: 12 }, [['11 hands', { crew: 11 }], ['one already', { counts: { sickbay: 1 } }], ['refused', { refuse: ['sickbay'] }]]],
    ['mess', { counts: { mess: 0 }, crew: 14 }, [['13 hands', { crew: 13 }], ['one already', { counts: { mess: 1 } }], ['refused', { refuse: ['mess'] }]]],
    ['yard', { counts: { yard: 0 }, crew: 16 }, [['15 hands', { crew: 15 }], ['no barracks', { counts: { barracks: 0 } }], ['one already', { counts: { yard: 1 } }], ['refused', { refuse: ['yard'] }]]],
    ['assembly', { counts: { assembly: 0, foundry: 3 } }, [['2 foundries', { counts: { assembly: 0, foundry: 2 } }], ['one already', { counts: { foundry: 3, assembly: 1 } }], ['refused', { counts: { assembly: 0 }, refuse: ['assembly'] }]]],
    ['magazine', { counts: { magazine: 0 }, myGuns: 3 }, [['2 guns', { counts: { magazine: 0 }, myGuns: 2 }], ['one already', { counts: { magazine: 1 }, myGuns: 3 }], ['refused', { counts: { magazine: 0 }, myGuns: 3, refuse: ['magazine'] }], ['guns not yet built, or not guns', { counts: { magazine: 0 }, myGuns: 2, myExtra: [{ built: false, type: 'autocannon' }, { built: true, type: 'seismic' }] }]]],
    ['drone', { counts: { drone: 0 }, lost: 1, crew: 29 }, [['nothing lost, no war yet', { counts: { drone: 0 }, crew: 29 }], ['a minute-long war', { counts: { drone: 0 }, warT: 300, crew: 29 }], ['one already', { counts: { drone: 1 }, lost: 1, crew: 29 }], ['refused', { counts: { drone: 0 }, lost: 1, refuse: ['drone'] }]]],
    ['drone', { counts: { drone: 0 }, warT: 301, crew: 29 }, []],
    ['drone', { counts: { drone: 1 }, lost: 1, crew: 30 }, [['two already', { counts: { drone: 2 }, lost: 1, crew: 30 }]]],
    ['beacon', { counts: { beacon: 0 }, theirGuns: 2 }, [['one gun', { counts: { beacon: 0 }, theirGuns: 1 }], ['one already against 2 guns', { counts: { beacon: 1 }, theirGuns: 2 }], ['refused', { counts: { beacon: 0 }, theirGuns: 2, refuse: ['beacon'] }], ['guns not yet built, or not guns', { counts: { beacon: 0 }, theirGuns: 1, theirExtra: [{ built: false, type: 'autocannon' }, { built: true, type: 'seismic' }] }]]],
    ['beacon', { counts: { beacon: 1 }, theirGuns: 4 }, [['two already against 4 guns', { counts: { beacon: 2 }, theirGuns: 4 }]]],
    ['beacon', { counts: { beacon: 2 }, theirGuns: 6 }, [['three already against 6 guns', { counts: { beacon: 3 }, theirGuns: 6 }], ['and never a fourth', { counts: { beacon: 3 }, theirGuns: 12 }]]],
    ['mesh', { counts: { mesh: 0 }, raided: 1 }, [['not raided, no airships', { counts: { mesh: 0 } }], ['two already', { counts: { mesh: 2 }, raided: 1 }], ['refused', { counts: { mesh: 0 }, raided: 1, refuse: ['mesh'] }]]],
    ['mesh', { counts: { mesh: 1 }, foeAir: true }, [['two already', { counts: { mesh: 2 }, foeAir: true }]]],
    ['shieldproj', { counts: { shieldproj: 0 }, theirGuns: 4, supply: 12, t: { crystal: 6 } }, [['3 guns', { counts: { shieldproj: 0 }, theirGuns: 3, supply: 12, t: { crystal: 6 } }], ['11 power spare', { counts: { shieldproj: 0 }, theirGuns: 4, supply: 11, t: { crystal: 6 } }], ['5 crystal', { counts: { shieldproj: 0 }, theirGuns: 4, supply: 12, t: { crystal: 5 } }], ['one already', { counts: { shieldproj: 1 }, theirGuns: 4, supply: 12, t: { crystal: 6 } }], ['refused', { counts: { shieldproj: 0 }, theirGuns: 4, supply: 12, t: { crystal: 6 }, refuse: ['shieldproj'] }]]],
    ['shieldproj', { counts: { shieldproj: 0 }, theirGuns: 4, supply: 21, demand: 9, t: { crystal: 6 } }, [['power already spoken for', { counts: { shieldproj: 0 }, theirGuns: 4, supply: 20, demand: 9, t: { crystal: 6 } }]]],
    ['refinery', { counts: { refinery: 0 }, t: { ore: 251 }, net: { ore: 0.21 } }, [['250 ore', { counts: { refinery: 0 }, t: { ore: 250 }, net: { ore: 0.21 } }], ['ore not coming in', { counts: { refinery: 0 }, t: { ore: 251 }, net: { ore: 0.2 } }], ['one already', { counts: { refinery: 1 }, t: { ore: 251 }, net: { ore: 0.21 } }], ['refused', { counts: { refinery: 0 }, t: { ore: 251 }, net: { ore: 0.21 }, refuse: ['refinery'] }]]],
  ];
  for (const [type, yes, no] of cases) {
    check(want(yes) === type, `the Turtle should want a ${type} when ${JSON.stringify(yes)} (${none(want(yes))})`);
    const from = EARLY.includes(type) ? [first, late] : [late, first];
    check(from[0](ctx(yes)) === type && from[1](ctx(yes)) === null, `the ${type} should come from the ${EARLY.includes(type) ? 'first hook' : 'rules'} alone`);
    for (const [why, o] of no) {
      // the room itself is absent unless the case says how many there are, or every case would be null because the hold is full of them
      const n = Object.assign({}, o, { counts: Object.assign({ [type]: 0 }, o.counts) });
      check(want(n) === null, `but not a ${type} with ${why} (${none(want(n))})`);
    }
  }
  // One hold, everything wanted at once: the wishes come in a fixed order, and each is wanted again until it has all it should.
  {
    const o = { counts: { foundry: 3, barracks: 1, geoplant: 1, condenser: 1 }, crew: 60, myGuns: 3, theirGuns: 6, lost: 1, raided: 1, foeAir: true, supply: 100, t: { ore: 300, crystal: 100 }, net: { ore: 1 } };
    for (const t of TYPES) if (!(t in o.counts)) o.counts[t] = 0;
    const order = [];
    for (let i = 0; i < 30; i++) {
      const w = want(o);
      if (!w) break;
      order.push(w);
      o.counts[w]++;
    }
    const expect = ['seismic', 'battery', 'reclaimer', 'reclaimer', 'sickbay', 'mess', 'yard', 'assembly', 'magazine', 'drone', 'drone', 'beacon', 'beacon', 'beacon', 'mesh', 'mesh', 'shieldproj', 'refinery'];
    check(order.join() === expect.join(), `the Turtle's wishes should come in this order (${order.join()})`);
  }
  check(B.DOCTRINES.turtle.quake === 8, 'the Turtle should plan 8 beams a think after a warned tremor');
  check(JSON.stringify(B.DOCTRINES.turtle.raid) === '{"gap":600}' && JSON.stringify(B.DOCTRINES.turtle.guns) === '{"every":240,"max":12}' && B.DOCTRINES.turtle.garrison === undefined, `the Turtle changes the raid gap and the gun schedule and nothing else (${JSON.stringify([B.DOCTRINES.turtle.raid, B.DOCTRINES.turtle.guns, B.DOCTRINES.turtle.garrison])})`);
}

// ---- the Turtle props its ceilings when a sensor has felt a tremor coming
{
  // One standard match to ten minutes, kept as a save: every case below starts from the same hold, changing only the doctrine and the tremor.
  const base = B.createMatch({ seed: 1, diff: 'normal', ai: [0, 1], events: true });
  while (!base.over && base.time < 600) {
    B.step(base, 0.05);
    base.events.length = 0;
  }
  const save = JSON.parse(JSON.stringify(B.serialise(base)));
  /** Side 1's hold with every ceiling that has rock under it marked weak. */
  const hold = (doc, phase, sensed) => {
    const s = JSON.parse(JSON.stringify(save));
    s.doctrine = doc ? [null, doc] : null;
    const M = B.restore(s);
    const F = M.sides[1];
    for (let i = 0; i < B.N; i++) {
      if (F.kind[i] !== B.OPEN || F.fix[i] === B.BEAM) continue;
      const c = B.colOf(i);
      const r = B.rowOf(i);
      let k = 1;
      while (k <= 3 && r + k < B.GH && F.kind[B.idx(c, r + k)] === B.OPEN) k++;
      if (k <= 3 && r + k < B.GH && B.isRockK(F.kind[B.idx(c, r + k)])) F.weak[i] = 1;
    }
    Object.assign(M.ev, { at: 1e9, phase, kind: phase ? 'tremor' : '', strike: M.time + 35, told: [1, 1], sensed });
    return { M, F };
  };
  /** Props planned in one think of the AI: the columns it chose. */
  const oneThink = (doc, phase, sensed) => {
    const { M, F } = hold(doc, phase, sensed);
    const had = new Set(F.plans);
    // Make it think on the very next step, before anything else can move the hold.
    F.ai.t = 0;
    B.step(M, 0.05);
    M.events.length = 0;
    check(F.ai.t > 0, 'the AI should have thought on that step');
    return new Set(F.plans.filter((p) => p.type === 'beam' && !had.has(p)).map((p) => p.c)).size;
  };
  const calm = oneThink('turtle', '', [0, 0]);
  check(calm === 3, `an ordinary think should prop three columns, the Turtle's too (${calm})`);
  const warned = oneThink('turtle', 'warn', [0, 1]);
  // This hold has 10 ceilings that can be propped, and 3 + 8 is more than that: the Turtle takes every one of them.
  check(warned === 10, `a Turtle warned by its sensor should prop every ceiling it can reach in one think (${warned} against ${calm})`);
  {
    // The number asked for is the doctrine's own: with the knob at 5 it is five more than an ordinary think, no matter what else is in the code.
    const knob = B.DOCTRINES.turtle.quake;
    B.DOCTRINES.turtle.quake = 5;
    try {
      const five = oneThink('turtle', 'warn', [0, 1]);
      check(five - calm === 5, `with the knob at 5 the Turtle should prop five more columns (${five} against ${calm})`);
    } finally {
      B.DOCTRINES.turtle.quake = knob;
    }
  }
  const deaf = oneThink('turtle', 'warn', [0, 0]);
  check(deaf === calm, `a warning with no sensor to hear it should change nothing (${deaf} against ${calm})`);
  const quaking = oneThink('turtle', 'quake', [0, 1]);
  check(quaking === calm, `once the ground is already shaking there is no more to be done (${quaking} against ${calm})`);
  const std = oneThink(null, 'warn', [0, 1]);
  check(std === 3, `the standard AI should do nothing special for a tremor (${std})`);
  check(oneThink('rusher', 'warn', [0, 1]) === 3 && oneThink('raider', 'warn', [0, 1]) === 3, 'nor should the Rusher or the Raider');
  check(B.DOCTRINES.rusher.quake === undefined && B.DOCTRINES.raider.quake === undefined, 'only the Turtle has a tremor reaction');
  {
    // most matches in the tests have no events at all (`M.ev` is null): a Turtle must think through one without touching it
    const M = B.createMatch({ seed: 1, diff: 'normal', ai: [1], doctrine: [null, 'turtle'] });
    check(M.ev === null, 'setup: a match made without events has none');
    let err = null;
    try {
      for (let k = 0; k < 20 * 20; k++) B.step(M, 0.05);
    } catch (e) {
      err = e.message;
    }
    check(err === null, `a Turtle should think through a match with no events (${err})`);
  }
  // aiShore's own limit: three by default, the number asked for otherwise, and never more than there are ceilings to prop.
  const props = (limit) => {
    const { M, F } = hold(null, '', [0, 0]);
    const had = new Set(F.plans);
    if (limit === undefined) B.aiShore(M, F);
    else B.aiShore(M, F, limit);
    return new Set(F.plans.filter((p) => p.type === 'beam' && !had.has(p)).map((p) => p.c)).size;
  };
  check(props() === 3 && props(1) === 1 && props(5) === 5 && props(8) === 8 && props(11) === 10 && props(40) === 10, `aiShore should prop as many columns as it is asked to, to the 10 this hold has ceilings for (${[props(), props(1), props(5), props(8), props(11), props(40)]})`);
}

// ---- the Turtle's wire goes under the column a raider would dig down
{
  /** A standard match played to each of the given minutes on `seed`; at each, a copy of side 1's hold with all research done, and where a mesh and a room the same size (a drone bay) would go. */
  const slotsAt = (seed, minutes) => {
    const M = B.createMatch({ seed, diff: 'normal', ai: [0, 1], events: true });
    const out = {};
    for (const min of minutes) {
      while (!M.over && Math.round(M.time * 20) < min * 1200) {
        B.step(M, 0.05);
        M.events.length = 0;
      }
      const C = B.restore(JSON.parse(JSON.stringify(B.serialise(M))));
      const F = C.sides[1];
      B.grantTech(F, 'all');
      const f = B.homeField(F);
      const site = B.raidSite(F);
      const at = (type) => {
        const sl = B.aiSlot(C, F, type, f);
        return sl ? `${sl.c},${sl.r}` : null;
      };
      out[min] = { site: site && site.c, mesh: at('mesh'), drone: at('drone') };
    }
    return out;
  };
  // [seed, minute, the column a raider would dig down, where the mesh goes, where a room the same size goes (null: not asked)]. Each is a hold where the choice
  // turns on a different part of the scoring: how far a slot is off the column (either side of it), how deep it is, and that it replaces the ordinary score.
  const table = [
    [1, 11, 16, '17,16', '12,16'], // beside the column (one off), where the plain room goes five columns left
    [1, 14, 16, '5,10', null], // eleven columns off to the left in a shallow hall, edging out a deeper one five columns right (24 to 24.2)
    [1, 17, 16, '21,16', '15,19'], // five columns off, level with the column's hall, over a deeper hall nearer
    [1, 28, 16, '17,19', null], // the deep hall under the column (24.3) over a shallow one well off to the left (30.1); the first of two equal slots in it
    [1, 31, 17, '21,19', null], // four off in that deep hall (33.3) over the shallow one (36.1) and a deeper one nearer (36.4): close enough that the hall's own small weight decides it
    [2, 16, 17, '20,16', '13,19'], // the shallower hall three columns off over the deeper one, where the plain room goes
  ];
  const seeds = [...new Set(table.map((t) => t[0]))];
  const got = {};
  for (const sd of seeds) got[sd] = slotsAt(sd, table.filter((t) => t[0] === sd).map((t) => t[1]));
  for (const [sd, min, site, mesh, drone] of table) {
    const g = got[sd][min];
    check(g.site === site, `seed ${sd} at ${min} min: a raider would dig down column ${site} (${g.site})`);
    check(g.mesh === mesh, `seed ${sd} at ${min} min: the mesh should go at ${mesh} (${g.mesh})`);
    if (drone) check(g.drone === drone, `seed ${sd} at ${min} min: a room the same size should go at ${drone}, where the mesh does not (${g.drone})`);
  }
}

// ---- in a real match the Turtle builds the rooms the standard AI never does
{
  const NEW = ['seismic', 'battery', 'reclaimer', 'sickbay', 'mess', 'yard', 'assembly', 'magazine', 'drone', 'beacon', 'mesh', 'shieldproj', 'refinery'];
  /** Side 1 plays `doc` against a hold nobody runs (so nothing is shooting at it), all research done and the stores kept full: only the AI's own wishes decide what is built. Returns the new rooms side 1 has standing. */
  const live = (doc, until) => {
    const M = B.createMatch({ seed: 2, diff: 'normal', ai: [1], ceasefire: 0, doctrine: [null, doc] });
    const F = M.sides[1];
    B.grantTech(F, 'all');
    const count = () => {
      const n = {};
      for (const r of F.rooms) if (r.built && NEW.includes(r.type)) n[r.type] = (n[r.type] || 0) + 1;
      return n;
    };
    for (let k = 0; !M.over && M.time < 40 * 60 && !until(count()); k++) {
      B.step(M, 1 / 30);
      M.events.length = 0;
      if (k % 30 === 0) Object.assign(F.byId.get(F.coreId).inv, { alloy: 2000, crystal: 30, food: 600, water: 600, shells: 300 });
    }
    return count();
  };
  // Each wish is pinned on its own above; this is only that the hooks reach them in a running AI: the sensor ahead of the guns, and a spread of
  // the rest behind them (the hold is waiting on its dearer guns for much of this, so not all of them come in forty minutes).
  const got = live('turtle', (n) => Object.keys(n).length >= 4 && n.seismic);
  check(got.seismic >= 1, `the Turtle should have built a Seismic Sensor within forty minutes (${JSON.stringify(got)})`);
  check(Object.keys(got).length >= 4, `and at least three other kinds of the new rooms (${JSON.stringify(got)})`);
  const std = live(null, () => false);
  check(Object.keys(std).length === 0, `the standard AI should build none of them (${JSON.stringify(std)})`);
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
