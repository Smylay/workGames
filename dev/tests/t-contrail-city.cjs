// Contrail's town planner in Node: hundreds of towns on made-up land. Nothing may stand on a street, in the water, in
// another building or outside its town; every road that arrives gets a gate; and a town must look like one.
require('../../games/contrail/city.js');
const { Contrail } = globalThis;
const { shapes: P, TIERS } = Contrail;

const check = (ok, message) => {
  if (!ok) throw new Error(message);
};
const style = {
  walls: [0xdad6ce, 0xc2c8ce, 0xa8a49c, 0xe8e4dc], frame: 0x3e444b, deck: 0xc6c5be, runway: 0x52565b, glass: 0x2d4d63,
  accent: 0xd95830, accent2: 0x4c7c99, glow: 0xff8844, lawn: 0x4f7842, pool: 0x357a99,
};
const LANDS = {
  flat: () => () => 30,
  rolling: (s) => (x, z) => 60 + 26 * Math.sin(x / 700 + s) * Math.cos(z / 600),
  shore: (s) => (x) => (x + 150 + s * 40) * 0.06 + 8,
  island: () => (x, z) => 60 - Math.hypot(x, z) * 0.14,
  valley: () => (x, z) => 20 + (Math.abs(z) / 180) ** 2 * 20,
  bay: () => (x, z) => 40 - 60 * Math.exp(-((x - 420) ** 2 + (z - 120) ** 2) / 26000),
};
const LISTS = ['boxes', 'rounds', 'gables', 'hips', 'vaults', 'domes', 'glows', 'solids'];
const overlap = (a, b) => {
  if (Math.hypot(a.x - b.x, a.z - b.z) > Math.hypot(a.hw, a.hd) + Math.hypot(b.hw, b.hd)) return 0;
  let p = P.corners(a);
  const c = P.corners(b);
  for (let i = 0; i < 4 && p.length > 2; i++) {
    const [ax, az] = c[i];
    const [bx, bz] = c[(i + 1) % 4];
    const l = Math.hypot(bx - ax, bz - az);
    const nx = -(bz - az) / l;
    const nz = (bx - ax) / l;
    p = P.cut(p, nx, nz, nx * ax + nz * az);
  }
  return p.length > 2 ? P.area(p) : 0;
};
/** How far a point is onto a street (metres past its kerb), or below 0. */
const ontoStreet = (city, x, z) => {
  let most = -Infinity;
  for (const s of city.streets) {
    const l = Math.hypot(s.bx - s.ax, s.bz - s.az);
    if (l < 1) continue;
    const u = ((x - s.ax) * (s.bx - s.ax) + (z - s.az) * (s.bz - s.az)) / l;
    const v = Math.abs((x - s.ax) * (s.bz - s.az) - (z - s.az) * (s.bx - s.ax)) / l;
    if (u > 0 && u < l) most = Math.max(most, s.w / 2 - 1.5 - v);
  }
  return most;
};

let towns = 0;
const seen = {};
const tally = {};
for (const [name, make] of Object.entries(LANDS)) {
  for (const tier of Object.keys(TIERS)) {
    for (let seed = 1; seed <= 8; seed++) {
      const land = make(seed);
      const shape = Contrail.survey(land, 0, 0, tier);
      if (shape.size < TIERS[tier].least) continue;
      const gates = [[], [0.4], [0.3, 2.4], [1, 2.2, 4]][seed % 4];
      const biome = ['temperate', 'tropical', 'arctic', 'autumn', 'mediterranean', 'desert'][seed % 6];
      const plan = { seed, x: 0, z: 0, tier, shape, gates, land, biome, style };
      const city = Contrail.makeCity(plan);
      const where = `${name} ${tier} ${seed}`;
      towns += 1;
      check(JSON.stringify(city) === JSON.stringify(Contrail.makeCity(plan)), `${where}: the same seed gives the same town`);
      for (const list of LISTS) {
        for (const o of city[list]) check([o.x, o.z, o.hw, o.hd, o.a, o.y0, o.y1].every(Number.isFinite) && o.y1 > o.y0 && o.hw > 0 && o.hd > 0, `${where}: a bad shape in ${list} (${JSON.stringify(o)})`);
      }
      city.buildings.forEach((b, i) => {
        for (const [cx, cz] of P.corners(b)) {
          check(land(cx, cz) > 2, `${where}: a ${b.use} stands in the water`);
          check(city.holds(cx, cz, tier === 'hamlet' ? 10.1 : 2), `${where}: a ${b.use} stands outside the town`);
          check(ontoStreet(city, cx, cz) < 0.2, `${where}: a ${b.use} stands ${ontoStreet(city, cx, cz).toFixed(1)} m into a street`);
        }
        check(ontoStreet(city, b.x, b.z) < 0.2, `${where}: a street runs through a ${b.use}`);
        for (let j = i + 1; j < city.buildings.length; j++) check(overlap(b, city.buildings[j]) < 2, `${where}: a ${b.use} stands in a ${city.buildings[j].use}`);
        seen[b.use] = (seen[b.use] || 0) + 1;
      });
      for (const g of gates) check(city.gates.some((o) => Math.abs(Math.atan2(Math.sin(o.a - g), Math.cos(o.a - g))) < 0.43), `${where}: no gate for the road from ${g}`);
      // Every wall that a jet can see is one that it can hit.
      const loose = city.buildings.filter((b) => !city.solids.some((s) => Math.hypot(s.x - b.x, s.z - b.z) < Math.hypot(b.hw, b.hd)));
      check(!loose.length, `${where}: ${loose.length} buildings have nothing to hit`);
      if (tier === 'metro' || tier === 'city') {
        // The skyline: the middle is the tallest part, and there is more than one kind of quarter.
        const high = (from, to) => Math.max(0, ...city.buildings.filter((b) => b.use !== 'chimney' && Math.hypot(b.x, b.z) >= from * city.reach && Math.hypot(b.x, b.z) < to * city.reach).map((b) => b.y1 - b.y0));
        check(high(0, 0.35) > high(0.6, 2) * 1.5, `${where}: no skyline (${high(0, 0.35).toFixed(0)} m in the middle, ${high(0.6, 2).toFixed(0)} m outside)`);
        check(new Set(city.districts.map((d) => d.use)).size >= 3, `${where}: only ${[...new Set(city.districts.map((d) => d.use))]}`);
      }
      const t = (tally[tier] ||= []);
      t.push(city.buildings.length);
    }
  }
}
console.log(`  ${towns} towns · buildings each ${Object.entries(tally).map(([k, v]) => `${k} ${Math.min(...v)}-${Math.max(...v)}`).join(', ')} · ${JSON.stringify(seen)}`);
check(towns > 140, `most of the land can be built on (${towns})`);
for (const use of ['tower', 'office', 'flats', 'house', 'works', 'market', 'stadium', 'barn', 'tank', 'chimney', 'containers']) check(seen[use], `no ${use} in any town`);
check(Math.min(...tally.metro) > 90 && Math.max(...tally.metro) > 400, 'a metropolis is big');

// The town follows the ground: long in a valley, no nearer the sea than the shore.
{
  const flat = Contrail.survey(LANDS.flat(), 0, 0, 'metro');
  const valley = Contrail.survey(LANDS.valley(), 0, 0, 'metro');
  check(flat.R.every((r) => r === TIERS.metro.reach), 'nothing stops a town on a plain');
  check(valley.R[0] > valley.R[12] * 1.5, `a valley town is long (${valley.R[0]} by ${valley.R[12]})`);
  check(Contrail.survey(LANDS.shore(1), 0, 0, 'metro').why.includes('water'), 'the sea stops a town');
}

// A cliff right beside the middle: no place for a town, and one that a mission puts there anyway is still a sound one.
{
  const cliff = (x, z) => (x > 15 ? 300 : 30 + z * 0.01);
  for (const tier of Object.keys(TIERS)) {
    const shape = Contrail.survey(cliff, 0, 0, tier);
    check(shape.size === 0, `no room for a ${tier} at the foot of a cliff`);
    const city = Contrail.makeCity({ seed: 5, x: 0, z: 0, tier, shape, gates: [0, 2], land: cliff, style });
    check(city.gates.every((g) => Number.isFinite(g.x + g.z)) && city.reach > 0, `the ${tier} has gates`);
    for (const list of LISTS) check(city[list].every((o) => Number.isFinite(o.x + o.z + o.hw + o.hd + o.y0 + o.y1)), `the ${tier} at the foot of a cliff has bad ${list}`);
  }
  check(!Contrail.findSites({ land: (x) => (Math.floor(x / 60) % 2 ? 300 : 30), seed: 1, want: ['hamlet'] }).length, 'nor between cliffs');
}

// Finding places: apart from one another and from what is there already, largest first, and smaller ones where there is less room.
{
  const land = (x, z) => 60 * Math.sin(x / 900) * Math.cos(z / 800) + 20;
  const pole = { x: 1000, z: 1000 };
  const clear = (x, z, d) => Math.hypot(x - pole.x, z - pole.z) >= d;
  const want = ['metro', 'city', 'town', 'town', 'hamlet'];
  const sites = Contrail.findSites({ land, seed: 4, want, clear });
  console.log(`  places ${sites.map((s) => `${s.tier} ${Math.round(s.shape.size)}`).join(', ')}`);
  check(sites.length === want.length, `found ${sites.length} places`);
  sites.forEach((s, i) => {
    check(clear(s.x, s.z, 1150) && s.shape.size >= TIERS[s.tier].least, 'a place is clear and large enough');
    for (const o of sites.slice(i + 1)) check(Math.hypot(o.x - s.x, o.z - s.z) >= 1150, 'places are apart');
  });
  check(!Contrail.findSites({ land: () => -20, seed: 4, want }).length, 'no town in the open sea');
}
console.log('[contrail-city] ok');
