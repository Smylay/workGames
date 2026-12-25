// Contrail terrain: the six archetypes, their blends and biomes, matched to contracts (naval work gets
// more water), collisions on the drawn triangles, forests, roads and villages, and contracts
// that still play out on the autopilot over mountains, canyons and coasts.
const { run, sleep } = require('./harness.cjs');

const GPU_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};
const C = (page, fn, arg) => page.evaluate(fn, arg);
const ARCHETYPES = ['islands', 'basin', 'coast', 'mountains', 'massif', 'canyon', 'fjords', 'flatlands'];
// Share of the operation area under water, per archetype, over several seeds.
const A_SHOTS = new Set(['strike', 'escort']); // contracts to screenshot at the end
const WATER = { islands: [0.55, 0.95], basin: [0.25, 0.7], coast: [0.2, 0.7], mountains: [0, 0.1], massif: [0, 0.1], fjords: [0.12, 0.45], canyon: [0.02, 0.15], flatlands: [0, 0.15] };

run(
  'contrail-terrain',
  async (page, { shot }) => {
    await page.evaluate(() => localStorage.clear());
    await page.evaluate(() => (location.hash = '/play/contrail'));
    await page.waitForFunction(() => window.__contrail, null, { timeout: 60000 });
    const abort = async () => {
      await C(page, () => window.__contrail.state === 'flying' && window.__contrail.press('Escape'));
      await page.getByRole('button', { name: 'Abort contract' }).click();
    };

    // Each archetype: its water share, collisions that match the mesh, and its scenery.
    for (const type of ARCHETYPES) {
      const out = await C(
        page,
        ({ type }) => {
          const A = window.__contrail;
          if (!A.run) A.newRun('wren');
          A.run.act = 0;
          const water = [];
          let info = null;
          for (const seed of [101, 202, 303]) {
            A.fly(type === 'basin' ? 'shipping' : 'sweep', 2, null, type, seed);
            info = A.terrainInfo();
            water.push(info.water);
          }
          // Ray-cast the drawn terrain and compare with the height the game collides with.
          const ray = new THREE.Raycaster();
          let worst = 0;
          for (let i = 0; i < 60; i++) {
            const x = Math.sin(i * 12.9898) * 8000;
            const z = Math.cos(i * 78.233) * 8000;
            ray.set(new THREE.Vector3(x, 5000, z), new THREE.Vector3(0, -1, 0));
            const hit = ray.intersectObject(A.terrainMesh)[0];
            if (hit) worst = Math.max(worst, Math.abs(hit.point.y - A.heightAt(x, z)));
          }
          // Roads lie on dry land.
          const road = A.detailGroup.children.find((o) => o.isMesh && !o.isInstancedMesh && o.geometry.index && !o.geometry.parameters);
          let wet = 0;
          let verts = 0;
          if (road) {
            const p = road.geometry.attributes.position;
            for (let k = 0; k < p.count; k += 2) {
              verts += 1;
              if (A.heightAt((p.getX(k) + p.getX(k + 1)) / 2, (p.getZ(k) + p.getZ(k + 1)) / 2) < -2) wet += 1;
            }
          }
          return { info, water, worst, wet, verts };
        },
        { type },
      );
      console.log(`  ${type}: water ${out.water.map((w) => w.toFixed(2)).join(' ')} · ${JSON.stringify(out.info.details)} · mesh error ${out.worst.toFixed(3)} m`);
      assert(out.info.type === type && out.info.name, `${type} built (${JSON.stringify(out.info)})`);
      const [lo, hi] = WATER[type];
      assert(out.water.every((w) => w >= lo && w <= hi), `${type}: water share in ${lo}-${hi} (${out.water.map((w) => w.toFixed(2))})`);
      assert(out.worst < 0.5, `${type}: collisions follow the drawn triangles (worst ${out.worst.toFixed(2)} m)`);
      assert(out.info.details.trees > 1000, `${type}: forests (${out.info.details.trees} trees)`);
      assert(out.info.details.villages >= 2, `${type}: villages (${out.info.details.villages})`);
      assert(out.info.details.roads >= 1 && out.verts > 50, `${type}: roads (${out.info.details.roads})`);
      assert(out.wet / out.verts < 0.02, `${type}: roads keep out of the water (${out.wet}/${out.verts} wet)`);
      // A look from above the start, for the screenshots.
      await C(page, () => {
        const A = window.__contrail;
        const P = A.player;
        P.pos.set(0, Math.max(2200, A.ground(0, -6000) + 600), -6000);
        P.quat.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.35);
        P.fwd.set(0, 0, 1).applyQuaternion(P.quat);
        P.up.set(0, 1, 0).applyQuaternion(P.quat);
        A.aimOff(0, 0);
      });
      await sleep(600);
      await shot(type);
      await abort();
    }

    // Matching terrain to contracts: naval contracts get watery archetypes, ground strikes never
    // get the islands, and naval contracts end up with far more water than land-heavy ones.
    const matched = await C(page, () => {
      const A = window.__contrail;
      A.run.act = 0;
      const picks = {};
      let blends = 0;
      let picked = 0; // seeds of its own for each contract: the same few for all of them make a poor sample
      for (const type of ['sweep', 'intercept', 'strike', 'escort', 'shipping', 'bounty', 'leviathan', 'bastion', 'wraith']) {
        picks[type] = new Set();
        for (let s = 0; s < 400; s++) {
          const t = A.pickTerrain(type, picked++ * 104729 + 7);
          picks[type].add(t.type);
          if (t.mix) blends += 1;
        }
        picks[type] = [...picks[type]].sort();
      }
      const water = {};
      for (const type of ['shipping', 'bastion', 'strike', 'bounty']) {
        let sum = 0;
        for (let s = 0; s < 6; s++) {
          A.fly(type, 2, null, null, 5000 + s * 31);
          sum += A.terrainInfo().water;
        }
        water[type] = sum / 6;
      }
      return { picks, blends: blends / picked, water };
    });
    console.log(`  picks ${JSON.stringify(matched.picks)} · ${(matched.blends * 100).toFixed(1)}% blended · water ${JSON.stringify(matched.water)}`);
    for (const t of ['shipping', 'bastion']) assert(matched.picks[t].every((x) => ['islands', 'basin', 'coast'].includes(x)), `${t} only gets watery terrain (${matched.picks[t]})`);
    assert(!matched.picks.strike.includes('islands'), 'strikes are never flown over the islands');
    assert(matched.picks.strike.length >= 3 && matched.picks.sweep.length >= 4, 'contracts vary their terrain');
    assert(matched.blends > 0.41 && matched.blends < 0.49, `about 45% of terrains blend into a second type (${matched.blends})`);
    const naval = Math.min(matched.water.shipping, matched.water.bastion);
    assert(naval > 0.3, `naval contracts get plenty of water (${JSON.stringify(matched.water)})`);
    assert(matched.water.strike < 0.15, `ground strikes are flown over land (${JSON.stringify(matched.water)})`);
    assert(naval > 2 * Math.max(matched.water.strike, matched.water.bounty), `naval contracts get far more water than strikes or dogfights (${JSON.stringify(matched.water)})`);
    await abort();

    // Canyons about a kilometre deep; basins ringed by hills with a river out to the sea; ships
    // only on water joined to the open sea; biomes by theatre.
    const shape = await C(page, () => {
      const A = window.__contrail;
      A.run.act = 0;
      const out = { canyon: [], basin: [], flat: [] };
      const pct = (list, q) => list.sort((a, b) => a - b)[Math.floor(list.length * q)];
      for (const seed of [101, 202, 303]) {
        A.fly('sweep', 2, null, 'canyon', seed);
        const hs = [];
        for (let z = -8000; z <= 8000; z += 400) for (let x = -8000; x <= 8000; x += 400) hs.push(A.heightAt(x, z));
        out.canyon.push({ plateau: Math.round(pct(hs, 0.5)), floor: Math.round(Math.min(...hs)) });
        A.fly('shipping', 2, null, 'basin', seed);
        const ring = [];
        let deep = 0;
        let joined = 0;
        for (let z = -9000; z <= 9000; z += 300) {
          for (let x = -9000; x <= 9000; x += 300) {
            const h = A.heightAt(x, z);
            if (h > 0) ring.push(h);
            if (h < -25 && Math.hypot(x, z) < 5000) {
              deep += 1;
              if (A.openWaterAt(x, z)) joined += 1;
            }
          }
        }
        const lane = A.findSeaLane(seed);
        out.basin.push({ hills: Math.round(pct(ring, 0.75)), deep, joined, laneBad: lane.bad });
        A.fly('sweep', 2, null, 'flatlands', seed);
        out.flat.push(A.findSeaLane(seed).bad);
      }
      // The climates that each kind of terrain gets, over every contract, theatre by theatre.
      const biomes = [0, 1, 2].map((act) => {
        const seen = {};
        let s = 0;
        for (const type of ['sweep', 'intercept', 'strike', 'escort', 'shipping', 'bounty', 'leviathan', 'bastion', 'wraith']) {
          for (let i = 0; i < 200; i++) {
            const t = A.pickTerrain(type, s++ * 104729 + 7, act);
            const of = (seen[t.type] ||= {});
            of[t.biome] = (of[t.biome] || 0) + 1;
          }
        }
        return seen;
      });
      A.run.act = 2;
      A.fly('sweep', 2, null, 'arctic:mountains>coast', 404);
      const arctic = A.terrainInfo().name;
      return { ...out, biomes, arctic };
    });
    console.log(`  canyons ${JSON.stringify(shape.canyon)} · basins ${JSON.stringify(shape.basin)} · flatland lanes ${shape.flat} · biomes ${JSON.stringify(shape.biomes)}`);
    for (const c of shape.canyon) assert(c.plateau > 650 && c.floor < 0, `canyons cut about a kilometre down to the river (${JSON.stringify(c)})`);
    for (const b of shape.basin) {
      assert(b.hills > 250, `the basin is ringed by hills (${JSON.stringify(b)})`);
      assert(b.deep > 50 && b.joined === b.deep, `the basin's lake is joined to the sea by its river (${JSON.stringify(b)})`);
      assert(b.laneBad <= 3, `a convoy lane fits on the basin lake (${JSON.stringify(b)})`);
    }
    assert(shape.flat.every((bad) => bad > 3), `no convoy lane on flatland lakes (${shape.flat})`);
    // Each terrain only gets climates that suit it, and the theatre decides which of them lead.
    const CLIMATES = {
      islands: ['tropical', 'temperate', 'arctic'],
      basin: ['temperate', 'tropical', 'autumn', 'arctic'],
      coast: ['temperate', 'tropical', 'autumn', 'arctic'],
      flatlands: ['temperate', 'autumn', 'arctic', 'desert'],
      mountains: ['temperate', 'autumn', 'arctic', 'desert'],
      canyon: ['desert', 'autumn'],
      fjords: ['arctic', 'temperate', 'autumn'],
      massif: ['mediterranean'],
    };
    const total = (act, biome) => Object.values(shape.biomes[act]).reduce((n, of) => n + (of[biome] || 0), 0);
    const leads = (act, terrain) => Object.entries(shape.biomes[act][terrain]).sort((a, b) => b[1] - a[1])[0][0];
    for (const act of [0, 1, 2]) {
      for (const [terrain, of] of Object.entries(shape.biomes[act])) assert(Object.keys(of).every((b) => CLIMATES[terrain].includes(b)), `${terrain} suits its climates (${Object.keys(of)})`);
      assert(new Set(Object.values(shape.biomes[act]).flatMap((of) => Object.keys(of))).size >= 4, `theatre ${act + 1} has at least four climates`);
    }
    assert(!total(0, 'arctic') && !total(1, 'arctic') && total(2, 'arctic') > 360, `arctic only in the Stormwall, and often there (${JSON.stringify(shape.biomes)})`);
    assert(leads(0, 'islands') === 'tropical' && leads(1, 'canyon') === 'desert' && leads(2, 'fjords') === 'arctic', `each theatre has its own weather (${JSON.stringify(shape.biomes)})`);
    assert(shape.arctic === 'Arctic mountains into coastal cliffs', `the biome names the terrain (${shape.arctic})`);
    await shot('arctic');
    await abort();
    await C(page, () => (window.__contrail.run.act = 0));

    // Contracts over hard ground still play out: ships on open water, ground targets on land,
    // couriers and bombers routed over the peaks, and a win on the autopilot.
    const cases = [
      ['shipping', 'basin>mountains'],
      ['shipping', 'basin'],
      ['shipping', 'coast'],
      ['bastion', 'islands>coast'],
      ['strike', 'mountains'],
      ['strike', 'desert:canyon>flatlands'],
      ['strike', 'autumn:canyon>mountains'],
      ['escort', 'mountains'],
      ['intercept', 'coast>mountains'],
      ['bounty', 'canyon'],
      ['sweep', 'mountains>coast'],
      ['leviathan', 'flatlands'],
    ];
    for (const [type, terrain] of cases) {
      const out = await C(
        page,
        ({ type, terrain }) => {
          const A = window.__contrail;
          if (!A.run) A.newRun('wren');
          A.run.act = type === 'bastion' ? 1 : 0;
          A.run.hp = 100;
          A.seedDice(1); // the fight's dice, seeded: the same fight every time
          try {
            A.fly(type, 2, null, terrain, 4242);
            const info = A.terrainInfo();
            const ships = A.units.filter((u) => u.ship).map((u) => (A.openWaterAt(u.pos.x, u.pos.z) ? A.heightAt(u.pos.x, u.pos.z) : 999));
            const sites = A.units.filter((u) => u.kind === 'ground' && !u.ship).map((u) => A.heightAt(u.pos.x, u.pos.z));
            const startClear = A.player.pos.y - A.ground(A.player.pos.x, A.player.pos.z);
            let lowest = Infinity;
            const r = A.simulate(0.5, { auto: true, god: true });
            let res = r;
            for (let i = 0; i < 600 && A.state === 'flying' && A.sortie.status === 'active'; i++) {
              res = A.simulate(0.5, { auto: true, god: true });
              const e = A.sortie.escortee;
              if (e && e.alive) lowest = Math.min(lowest, e.pos.y - A.ground(e.pos.x, e.pos.z));
            }
            return { ...res, status: A.sortie.status, info: info.name, ships, sites, startClear, lowest };
          } finally {
            A.seedDice(null);
          }
        },
        { type, terrain },
      );
      console.log(`  ${type} over ${out.info}: ${out.status} in ${Math.round(out.time)}s`);
      assert(out.ships.every((h) => h < -10), `${type} over ${terrain}: ships start on open water joined to the sea (${out.ships.map(Math.round)})`);
      assert(out.sites.every((h) => h > 5), `${type} over ${terrain}: ground sites are on land (${out.sites.map(Math.round)})`);
      assert(out.startClear > 400, `${type} over ${terrain}: the player starts well clear of the ground (${Math.round(out.startClear)} m)`);
      if (type === 'escort') assert(out.lowest > 200, `the courier stays clear of the mountains (lowest ${Math.round(out.lowest)} m)`);
      assert(out.status === 'won', `${type} over ${terrain} won on autopilot (${JSON.stringify(out)})`);
      if (A_SHOTS.has(type)) {
        await sleep(300);
        await shot(`${type}-${terrain.replace('>', '-').replace(':', '-')}`);
      }
      if (await C(page, () => window.__contrail.state === 'flying')) await abort();
      else await page.waitForSelector('.kit-overlay:not([hidden])');
    }

    // The menu backdrop gets scenery too.
    await C(page, () => window.__contrail.enterBase());
    await sleep(500);
    const showcase = await C(page, () => ({ terrain: window.__contrail.terrainInfo(), children: window.__contrail.detailGroup.children.length }));
    assert(showcase.children > 3 && ['islands', 'coast', 'basin', 'flatlands'].includes(showcase.terrain.type), `the base screen backdrop has scenery (${JSON.stringify(showcase)})`);
  },
  { query: '?debug', args: GPU_ARGS },
);
