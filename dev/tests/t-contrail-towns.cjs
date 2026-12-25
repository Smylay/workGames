// Contrail's towns in the game: every kind of land has some, they stand on dry ground, the country roads stop at their
// gates, their buildings are solid and can be seen from afar, the harbour mission has its city, and the mission
// generator offers only what can be flown. The planner itself is tested in t-contrail-city.cjs.
const { run, sleep } = require('./harness.cjs');

const GPU_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const assert = (ok, message) => {
  if (!ok) throw new Error(message);
};
const C = (page, fn, arg) => page.evaluate(fn, arg);
const LANDS = ['tropical:islands', 'temperate:basin', 'mediterranean:coast', 'arctic:mountains', 'mediterranean:massif', 'desert:canyon', 'temperate:fjords', 'autumn:flatlands'];

run(
  'contrail-towns',
  async (page, { shot }) => {
    await C(page, () => localStorage.clear());
    await C(page, () => (location.hash = '/play/contrail'));
    await page.waitForFunction(() => window.__contrail, null, { timeout: 60000 });
    /** Put the camera over a town and take its picture. */
    const look = async (i, dist, height, turn, label) => {
      await C(
        page,
        ({ i, dist, height, turn }) => {
          const A = window.__contrail;
          const s = A.settlements[i];
          const P = A.player;
          const g = A.ground(s.x, s.z);
          const from = new THREE.Vector3(s.x + Math.sin(turn) * dist, g + height, s.z + Math.cos(turn) * dist);
          const to = new THREE.Vector3(s.x, g + 20, s.z);
          P.pos.copy(from);
          P.quat.setFromUnitVectors(new THREE.Vector3(0, 0, 1), to.clone().sub(from).normalize());
          P.fwd.set(0, 0, 1).applyQuaternion(P.quat);
          P.up.set(0, 1, 0).applyQuaternion(P.quat);
          A.aimOff(0, 0);
        },
        { i, dist, height, turn },
      );
      await sleep(400);
      await shot(label);
    };

    for (const terrain of LANDS) {
      const out = await C(
        page,
        (terrain) => {
          const A = window.__contrail;
          if (!A.run) A.newRun('wren');
          A.god = true;
          const res = [];
          for (const seed of [11, 22]) {
            A.fly('sweep', 1, null, terrain, seed, 'clear');
            const towns = A.settlements;
            const road = A.detailGroup.children.find((o) => o.isMesh && !o.isInstancedMesh && o.geometry.index && !o.geometry.parameters);
            const p = road && road.geometry.attributes.position;
            let inTown = 0;
            let ends = 0;
            for (let k = 0; p && k < p.count; k += 2) {
              const x = (p.getX(k) + p.getX(k + 1)) / 2;
              const z = (p.getZ(k) + p.getZ(k + 1)) / 2;
              if (towns.some((t) => t.holds(x, z, -30))) inTown += 1;
              if (towns.some((t) => t.gates.some((g) => Math.hypot(g.x - x, g.z - z) < 8))) ends += 1;
            }
            const wet = towns.flatMap((t) => t.buildings).filter((b) => Contrail.shapes.corners(b).some(([x, z]) => A.heightAt(x, z) < 1)).length;
            res.push({ tiers: towns.map((t) => t.tier), inTown, ends, wet, roads: A.sortie.details.roads, buildings: towns.reduce((n, t) => n + t.buildings.length, 0) });
          }
          return res;
        },
        terrain,
      );
      console.log(`  ${terrain}: ${out.map((o) => `${o.tiers.join(' ')} · ${o.buildings} buildings, ${o.roads} roads, ${o.ends} gates`).join(' | ')}`);
      for (const o of out) {
        assert(o.tiers.length >= 3, `${terrain}: at least three towns (${o.tiers})`);
        assert(o.tiers.some((t) => t === 'metro' || t === 'city'), `${terrain}: a city among them (${o.tiers})`);
        assert(o.wet === 0, `${terrain}: ${o.wet} buildings in the water`);
        assert(o.inTown === 0, `${terrain}: a country road runs into a town (${o.inTown} points)`);
        assert(o.roads === 0 || o.ends > 0, `${terrain}: roads end at the gates`);
      }
      if (/islands|canyon|coast/.test(terrain)) await look(0, 900, 420, 0.8, terrain.replace(':', '-'));
    }

    // Houses are there from two kilometres off. (With a 16-bit depth buffer the ground swallowed them at one.)
    const far = await C(page, () => {
      const A = window.__contrail;
      A.fly('sweep', 1, null, 'temperate:flatlands', 101, 'clear');
      const s = A.settlements[0];
      const cam = A.camera;
      const g = A.ground(s.x, s.z);
      const gl = A.renderer.getContext();
      const w = gl.drawingBufferWidth;
      const hgt = gl.drawingBufferHeight;
      const roofs = [];
      A.detailGroup.traverse((o) => o.isInstancedMesh && !o.userData.foliage && roofs.push(o));
      const view = () => {
        cam.position.set(s.x + 1500, g + 900, s.z + 1100);
        cam.up.set(0, 1, 0);
        cam.lookAt(s.x, g, s.z);
        cam.fov = 40;
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld(true);
        A.drawFrame();
        const px = new Uint8Array(w * hgt * 4);
        gl.readPixels(0, 0, w, hgt, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return px;
      };
      const withThem = view();
      for (const o of roofs) o.visible = false;
      const without = view();
      for (const o of roofs) o.visible = true;
      // How much of the ring where the houses are changes. Everything past the town is left out.
      let changed = 0;
      for (let i = 0; i < withThem.length; i += 4) if (Math.abs(withThem[i] - without[i]) + Math.abs(withThem[i + 1] - without[i + 1]) + Math.abs(withThem[i + 2] - without[i + 2]) > 30) changed += 1;
      return { share: changed / (w * hgt), meshes: roofs.length };
    });
    console.log(`  from 2 km the buildings of a city cover ${(far.share * 100).toFixed(1)}% of the view`);
    assert(far.share > 0.04, `the buildings show from afar (${(far.share * 100).toFixed(1)}% of the view)`);

    // Buildings are solid: a jet flown at a tower crashes into it, one flown over it does not.
    const crash = await C(page, () => {
      const A = window.__contrail;
      const fly = (over) => {
        A.run.hp = 100;
        A.fly('sweep', 1, null, 'temperate:flatlands', 101, 'clear');
        A.god = false;
        const t = A.settlements[0];
        const b = t.buildings.filter((q) => q.use === 'tower').sort((p, q) => q.y1 - p.y1)[0];
        const P = A.player;
        P.pos.set(b.x, over ? b.y1 + 90 : b.y0 + (b.y1 - b.y0) * 0.45, b.z - 60);
        P.quat.identity();
        P.fwd.set(0, 0, 1);
        P.up.set(0, 1, 0);
        P.path.set(0, 0, 1);
        A.simulate(0.5, { auto: false, god: false });
        return { alive: P.hp > 0, why: A.sortie.downReason || null };
      };
      return { into: fly(false), over: fly(true) };
    });
    console.log(`  into a tower: ${JSON.stringify(crash.into)} · over it: ${JSON.stringify(crash.over)}`);
    assert(!crash.into.alive && /Crashed into a building/.test(crash.into.why || ''), `a tower is solid (${JSON.stringify(crash.into)})`);
    assert(crash.over.alive, `the air over it is not (${JSON.stringify(crash.over)})`);

    // The harbour of the intercept mission is a metropolis on its own spot, and it lights up at dusk.
    const harbour = await C(page, () => {
      const A = window.__contrail;
      A.run.hp = 100;
      A.fly('intercept', 2, null, 'temperate:basin', 3, 'underdeck');
      A.god = true;
      const t = A.settlements[0];
      return { tier: t.tier, z: t.z, buildings: t.buildings.length, night: A.cityArt.night.value };
    });
    console.log(`  harbour ${JSON.stringify(harbour)}`);
    assert(harbour.tier === 'metro' && harbour.z === -4200 && harbour.buildings > 300, `the harbour is a city (${JSON.stringify(harbour)})`);
    assert(harbour.night > 0.8, `its lights are on with the sun on the horizon (${harbour.night})`);
    await look(0, 620, 240, 2.4, 'dusk');

    // Strike targets can be hit: a clear dive from several sides, in the deepest canyons too.
    const open = await C(page, () => {
      const A = window.__contrail;
      const out = [];
      for (const t of ['temperate:canyon', 'autumn:canyon>mountains', 'mediterranean:massif', 'arctic:fjords']) {
        for (const seed of [44, 45]) {
          A.fly('strike', 3, null, t, seed);
          for (const u of A.units) if (u.isTarget) out.push(A.openSides(u.pos.x, u.pos.z));
        }
      }
      return out;
    });
    assert(Math.min(...open) >= 3, `every strike target can be dived at (${open})`);
    await C(page, () => window.__contrail.press('Escape'));
    await page.getByRole('button', { name: 'Abort contract' }).click();

    // The mission generator: a naval contract offers water only, and the campaign is untouched.
    await C(page, () => window.__contrail.enterBase());
    const before = await C(page, () => JSON.stringify({ step: window.__contrail.run.step, credits: window.__contrail.run.credits }));
    await page.reload();
    await page.waitForFunction(() => window.__contrail, null, { timeout: 60000 });
    await page.getByRole('button', { name: 'Single mission' }).click();
    await page.getByRole('radio', { name: 'Anti-shipping' }).click();
    const lands = await page.locator('.ct-gen .kit-option').filter({ hasText: 'Terrain' }).getByRole('radio').allTextContents();
    assert(lands.length === 3 && !lands.some((t) => /Mountain|Massif|canyon|Fjord|Flat/i.test(t)), `a naval mission needs water (${lands})`);
    const texts = await page.locator('.ct-gen').innerText();
    assert(!/underdeck|lowfog/.test(texts), 'the weather has names, not ids');
    await page.getByRole('radio', { name: /^Low sun/ }).click();
    await shot('generator');
    await page.getByRole('button', { name: 'Launch mission' }).click();
    await page.waitForFunction(() => window.__contrail.state === 'flying', null, { timeout: 30000 });
    const ships = await C(page, () => window.__contrail.units.filter((u) => u.ship).map((u) => window.__contrail.heightAt(u.pos.x, u.pos.z)));
    assert(ships.length && ships.every((h) => h < -10), `the convoy is afloat (${ships.map(Math.round)})`);
    await C(page, () => window.__contrail.press('Escape'));
    await page.getByRole('button', { name: 'Abort contract' }).click();
    await page.getByRole('button', { name: 'Main menu' }).click();
    const after = await C(page, () => window.__contrail.run && JSON.stringify({ step: window.__contrail.run.step, credits: window.__contrail.run.credits }));
    assert(after === before, `the campaign is as it was (${before}, ${after})`);
  },
  { query: '?debug', args: GPU_ARGS },
);
