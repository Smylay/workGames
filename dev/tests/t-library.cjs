// The asset library (games/_shared/library) and its gallery (dev/viewer/library.html).
// In Node: the same seed gives the same dice, noise, textures, props and particles; meshes are sound (indices in range, no
// NaN, unit normals, closed shapes facing out, props standing on the ground); textures tile without a seam; palettes are
// readable; every font has its stylesheet and licence; the three.js adapter builds parts and copies; and INDEX.md lists
// everything there is and nothing that isn't.
// In the browser: L.load and L.font work inside the app from file://, the gallery has a tile for everything, every tile
// draws, every font loads, and nothing errors or reaches outside.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { pathToFileURL } = require('url');
const { run } = require('./harness.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const LIB = path.join(ROOT, 'games', '_shared', 'library');
const PAGE = pathToFileURL(path.join(ROOT, 'dev', 'viewer', 'library.html')).href;
const t0 = Date.now();

const THREE = require(path.join(ROOT, 'games', '_shared', 'vendor', 'three.min.js'));
for (const f of ['core', 'palettes', 'shapes', 'props', 'three', 'textures', 'canvas', 'particles']) require(path.join(LIB, `${f}.js`));
const L = globalThis.WorkGames.library;
const INDEX = fs.readFileSync(path.join(LIB, 'INDEX.md'), 'utf8');
const say = (m) => console.log(`[library] ${m}`);

// ---------------------------------------------------------------- dice and noise
{
  const a = L.rng('x');
  const b = L.rng('x');
  const seq = [...Array(50)].map(() => a());
  assert.deepStrictEqual(seq, [...Array(50)].map(() => b()), 'same seed, same dice');
  assert(seq.every((v) => v >= 0 && v < 1), 'dice in [0, 1)');
  const r = L.rng(3);
  for (let i = 0; i < 200; i++) {
    const k = r.int(2, 5);
    assert(k >= 2 && k <= 5 && Number.isInteger(k), 'int is inclusive and whole');
  }
  const f1 = L.rng(9).fork('a');
  const f2 = L.rng(9).fork('a');
  assert.strictEqual(f1(), f2(), 'forks are seeded');
  assert.notStrictEqual(L.rng(9).fork('a')(), L.rng(9).fork('b')(), 'forks with other labels differ');

  const n = L.noise(5);
  let seam = 0;
  for (let i = 0; i < 300; i++) {
    const y = i * 0.037;
    seam = Math.max(seam, Math.abs(n.fbm(0.3, y, { period: [4, 6] }) - n.fbm(4.3, y, { period: [4, 6] })));
    seam = Math.max(seam, Math.abs(n.ridge(y, 0.1, { period: 5 }) - n.ridge(y, 5.1, { period: 5 })));
    seam = Math.max(seam, Math.abs(n.warp(0, y, { period: 3 }) - n.warp(3, y, { period: 3 })));
    seam = Math.max(seam, Math.abs(n.worley(0.2, y, { period: 6 }).f1 - n.worley(6.2, y, { period: 6 }).f1));
  }
  assert(seam < 1e-9, `noise with a period tiles (worst ${seam})`);
  const many = [...Array(2000)].map((_, i) => n.fbm(i * 0.13, i * 0.07));
  assert(Math.min(...many) >= 0 && Math.max(...many) <= 1 && Math.max(...many) - Math.min(...many) > 0.4, 'fbm spans 0 to 1');
  assert.strictEqual(L.colour.mix('#000000', '#ffffff', 0.5), '#808080');
  assert.strictEqual(L.colour.ramp(['#000000', '#ff0000', '#ffffff'])(0.5), '#ff0000');
  assert(Math.abs(L.colour.contrast('#000000', '#ffffff') - 21) < 1e-9);
  say('dice, noise and colours: ok');
}

// ---------------------------------------------------------------- palettes
for (const p of L.palettes.list) {
  for (const role of L.palettes.ROLES) assert(/^#[0-9a-f]{6}$/.test(p[role]), `${p.id}.${role} is #rrggbb`);
  assert.strictEqual(p.ramp.length, 6, `${p.id} has a ramp of six`);
  const lum = p.ramp.map((c) => L.colour.contrast(c, '#000000'));
  assert(lum.every((v, i) => !i || v >= lum[i - 1]), `${p.id}'s ramp goes from dark to light`);
  for (const [a, b, least] of [['ink', 'bg', 4.5], ['ink', 'surface', 4.5], ['muted', 'bg', 3]]) {
    const c = L.colour.contrast(p[a], p[b]);
    assert(c >= least, `${p.id}: ${a} on ${b} reads at ${c.toFixed(2)}, wants ${least}`);
  }
}
assert.strictEqual(L.palettes.make('reef', { accent: '#000000' }).accent, '#000000');
say(`${L.palettes.list.length} palettes: readable`);

// ---------------------------------------------------------------- meshes
const volume = (m) => {
  let v = 0;
  const p = m.pos;
  for (let i = 0; i < m.idx.length; i += 3) {
    const [a, b, c] = [m.idx[i], m.idx[i + 1], m.idx[i + 2]].map((k) => [p[k * 3], p[k * 3 + 1], p[k * 3 + 2]]);
    v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return v;
};
function sound(name, m) {
  assert(m instanceof L.shapes.Mesh, `${name} is a mesh`);
  assert(m.triangles > 0, `${name} has triangles`);
  assert.strictEqual(m.idx.length % 3, 0, `${name}: whole triangles`);
  assert.strictEqual(m.nor.length, m.pos.length, `${name}: a normal per corner`);
  assert.strictEqual(m.col.length, m.pos.length, `${name}: a colour per corner`);
  assert.strictEqual(m.uv.length, (m.pos.length / 3) * 2, `${name}: a uv per corner`);
  assert(m.idx.every((i) => Number.isInteger(i) && i >= 0 && i < m.vertices), `${name}: indices in range`);
  assert(m.pos.every(Number.isFinite) && m.uv.every(Number.isFinite), `${name}: no NaN`);
  assert(m.col.every((c) => c >= 0 && c <= 1), `${name}: colours 0 to 1`);
  for (let i = 0; i < m.nor.length; i += 3) {
    const l = Math.hypot(m.nor[i], m.nor[i + 1], m.nor[i + 2]);
    assert(Math.abs(l - 1) < 1e-3, `${name}: normal ${i / 3} has length ${l}`);
  }
  for (const [part, p] of Object.entries(m.parts || {})) {
    sound(`${name}.${part}`, p.mesh);
    assert(p.pivot.length === 3 && p.pivot.every(Number.isFinite), `${name}.${part} has a pivot`);
  }
}
{
  const S = L.shapes;
  const closed = {
    box: S.box([1, 2, 3]),
    cylinder: S.cylinder(1, 0.5, 2),
    cone: S.cone(1, 2),
    sphere: S.sphere(1),
    ico: S.ico(1, { detail: 2 }),
    rock: S.rock(1, { seed: 3 }),
    lathe: S.lathe([[0, 0], [1, 0], [1.2, 1], [0.6, 2], [0, 2]]),
    extrude: S.extrude([[0, 0], [2, 0], [2, 2], [1.5, 2], [1.5, 0.8], [0.5, 0.8], [0.5, 2], [0, 2]], 0.5),
    tube: S.tube([[0, 0, 0], [1, 1, 0], [2, 1, 1], [3, 0, 1]], 0.2),
    torus: S.torus(1, 0.3),
    loft: S.loft([0, 1, 2].map((z) => [...Array(6).keys()].map((i) => [Math.cos((i / 6) * L.TAU), 1 + Math.sin((i / 6) * L.TAU), z]))),
  };
  for (const [name, m] of Object.entries(closed)) {
    sound(name, m);
    assert(volume(m) > 0, `${name} faces outward (volume ${volume(m).toFixed(3)})`);
    const flat = m.clone().flat();
    assert(Math.abs(volume(flat) - volume(m)) < 1e-6, `${name}.flat() keeps the shape`);
  }
  for (const name of ['box', 'cylinder', 'cone', 'sphere', 'ico', 'torus']) assert(Math.abs(closed[name].bounds().min[1]) < 1e-9, `${name} stands on y = 0`);
  sound('plane', S.plane(4, 4, { height: (x, z) => Math.sin(x) * z }));
  const moved = S.box([1, 1, 1]).transform({ at: [5, 0, 0], turn: 1, scale: [2, 1, 1] });
  assert(Math.abs(moved.bounds().min[1]) < 1e-9 && moved.bounds().min[0] > 3.5, 'transform moves and turns');
  assert(volume(S.box([1, 1, 1]).transform({ scale: [-1, 1, 1] })) > 0, 'a mirrored mesh still faces outward');
  say(`${Object.keys(closed).length + 1} shapes: sound and facing out`);
}

// ---------------------------------------------------------------- props
const HELPERS = ['spots', 'scatter', 'twoSided', 'strip'];
const PROPS = Object.keys(L.props).filter((k) => !HELPERS.includes(k));
for (const name of PROPS) {
  const start = Date.now();
  const m = L.props[name]({ seed: 7 });
  const ms = Date.now() - start;
  sound(name, m);
  const b = m.bounds();
  assert(Math.abs(b.min[1]) < 1e-6, `${name} stands on y = 0 (lowest point ${b.min[1]})`);
  assert(b.size.every((s) => s > 0.05), `${name} has a size`);
  assert(ms < 200, `${name} takes ${ms} ms to build`);
  assert(volume(m) > -1e-9, `${name} does not face inward`);
  const again = L.props[name]({ seed: 7 });
  assert.deepStrictEqual(again.pos, m.pos, `${name}: same seed, same prop`);
  const painted = L.props[name]({ seed: 7, colours: Object.fromEntries(['leaf', 'trunk', 'wood', 'stone', 'body', 'wall', 'skin', 'coat', 'cloth', 'hull', 'post', 'blade', 'stem', 'cap', 'cloud', 'rock', 'bark'].map((k) => [k, '#ff00ff'])) });
  assert(painted.col.some((c, i) => i % 3 === 1 && c === 0) || (painted.parts && Object.values(painted.parts).some((p) => p.mesh.col.some((c, i) => i % 3 === 1 && c === 0))), `${name}: o.colours changes a colour`);
}
for (const [prop, parts] of Object.entries({ car: ['wheelFL', 'wheelFR', 'wheelRL', 'wheelRR'], figure: ['head', 'armL', 'armR', 'legL', 'legR'], critter: ['head', 'legFL', 'legFR', 'legRL', 'legRR', 'tail'], chest: ['lid'] })) {
  assert.deepStrictEqual(Object.keys(L.props[prop]().parts).sort(), parts.sort(), `${prop} has its parts`);
}
for (const [prop, anchor] of [['house', 'door'], ['lamp', 'light'], ['sign', 'face'], ['rocket', 'flame'], ['car', 'seat']]) assert(L.props[prop]().anchors[anchor], `${prop} has anchor ${anchor}`);
{
  const spots = L.props.spots({ count: 30, area: [20, 20], gap: 2, seed: 4 });
  assert.strictEqual(spots.length, 30, 'spots finds room for 30');
  for (const a of spots) for (const b of spots) if (a !== b) assert(Math.hypot(a.at[0] - b.at[0], a.at[2] - b.at[2]) >= 2 - 1e-9, 'spots keep their gap');
  const wood = L.props.scatter((r) => L.props.pine({ seed: r.int(1, 1e6) }), { count: 10, area: 8, gap: 1.5, seed: 2 });
  sound('scatter', wood);
}
say(`${PROPS.length} props: sound, standing, seeded, recolourable, built in time`);

// ---------------------------------------------------------------- three.js
{
  const car = L.props.car();
  const g = L.three.object(THREE, car, L.three.material(THREE));
  assert.strictEqual(Object.keys(g.userData.parts).length, 4, 'object puts each part in a pivot');
  const w = g.userData.parts.wheelFL;
  assert.deepStrictEqual(w.position.toArray(), car.parts.wheelFL.pivot, 'the pivot sits where the part turns');
  assert(g.userData.anchors.seat.isVector3, 'anchors become Vector3s');
  const geo = L.three.geometry(THREE, L.props.house(), { linear: true });
  assert.strictEqual(geo.attributes.color.count, geo.attributes.position.count);
  const inst = L.three.instanced(THREE, L.props.pine(), L.props.spots({ count: 12, seed: 1 }));
  assert.strictEqual(inst.count, 12, 'instanced makes one copy per place');
  const tex = L.three.texture(THREE, L.tex.brick({ size: 32 }), { repeat: [3, 2] });
  assert(tex.isDataTexture && tex.repeat.x === 3);
  say('three.js adapter: ok');
}

// ---------------------------------------------------------------- textures
{
  const lumAt = (t, x, y) => {
    const i = (y * t.w + x) * 4;
    return 0.2126 * t.data[i] + 0.7152 * t.data[i + 1] + 0.0722 * t.data[i + 2];
  };
  for (const name of L.tex.PAINTERS) {
    const start = Date.now();
    const t = L.tex[name]({ size: 128, seed: 3 });
    const ms = Date.now() - start;
    assert(t.w === 128 && t.h === 128 && t.data.length === 128 * 128 * 4 && t.height.length === 128 * 128, `${name}: size`);
    assert(t.height.every((h) => h >= 0 && h <= 1), `${name}: height 0 to 1`);
    assert.deepStrictEqual(L.tex[name]({ size: 128, seed: 3 }).data, t.data, `${name}: same seed, same picture`);
    // Seams: the step from the last column to the first must look like any other step between neighbours.
    let inside = 0;
    let across = 0;
    let insideV = 0;
    let acrossV = 0;
    for (let k = 0; k < 128; k++) {
      across += Math.abs(lumAt(t, 127, k) - lumAt(t, 0, k));
      inside += Math.abs(lumAt(t, 63, k) - lumAt(t, 64, k)) + Math.abs(lumAt(t, 31, k) - lumAt(t, 32, k)) + Math.abs(lumAt(t, 95, k) - lumAt(t, 96, k));
      acrossV += Math.abs(lumAt(t, k, 127) - lumAt(t, k, 0));
      insideV += Math.abs(lumAt(t, k, 63) - lumAt(t, k, 64)) + Math.abs(lumAt(t, k, 31) - lumAt(t, k, 32)) + Math.abs(lumAt(t, k, 95) - lumAt(t, k, 96));
    }
    inside /= 3;
    insideV /= 3;
    assert(across <= inside * 2.5 + 128, `${name} has a seam across (${(across / 128).toFixed(1)} against ${(inside / 128).toFixed(1)})`);
    assert(acrossV <= insideV * 2.5 + 128, `${name} has a seam down (${(acrossV / 128).toFixed(1)} against ${(insideV / 128).toFixed(1)})`);
    let sum = 0;
    let sq = 0;
    for (let y = 0; y < 128; y += 2) for (let x = 0; x < 128; x += 2) {
      const v = lumAt(t, x, y);
      sum += v;
      sq += v * v;
    }
    const nPix = 64 * 64;
    const spread = Math.sqrt(sq / nPix - (sum / nPix) ** 2);
    assert(spread > 2, `${name} is not flat (spread ${spread.toFixed(2)})`);
    assert(ms < 400, `${name} takes ${ms} ms at 128 x 128`);
  }
  const nm = L.tex.normalMap(L.tex.stone({ size: 32 }));
  assert(nm.data[2] > 127, 'a normal map points mostly out of the picture');
  assert.notDeepStrictEqual(L.tex.recolour(L.tex.rock({ size: 16 }), ['#000000', '#ff0000']).data, L.tex.rock({ size: 16 }).data);
  say(`${L.tex.PAINTERS.length} painters: seeded, seamless, not flat, quick`);
}

// ---------------------------------------------------------------- particles
{
  const play = () => {
    const fx = L.particles({ seed: 4, max: 400 });
    for (const name of Object.keys(L.particles.PRESETS)) fx.burst(name, 50, 50, { count: 5 });
    const rain = fx.spout('rain', { w: 100, rate: 200 });
    for (let i = 0; i < 30; i++) fx.step(1 / 60);
    rain.stop();
    return fx;
  };
  const a = play();
  assert.deepStrictEqual(a.list(), play().list(), 'same calls, same particles');
  assert(a.count > 0 && a.count <= 400, 'the pool keeps to its size');
  for (let i = 0; i < 60 * 8; i++) a.step(1 / 60);
  assert.strictEqual(a.count, 0, 'every particle dies once its life is over');
  const src = fs.readFileSync(path.join(LIB, 'particles.js'), 'utf8');
  assert(!/Math\.random/.test(src.replace(/^\s*\/\/.*$/gm, '')), 'particles never use Math.random');
  say('particles: seeded and tidy');
}

// ---------------------------------------------------------------- fonts
{
  const files = fs.readdirSync(path.join(LIB, 'fonts'));
  for (const f of L.FONTS) {
    const css = fs.readFileSync(path.join(LIB, 'fonts', `${f.id}.css`), 'utf8');
    for (const w of f.weights) assert(new RegExp(`font-family: "${f.family}";\\s*font-weight: ${w};`).test(css), `${f.id}.css has ${f.family} ${w}`);
    assert(!/url\((?!data:)/.test(css), `${f.id}.css loads nothing from outside`);
    assert(files.includes(`${f.id.toUpperCase()}-LICENSE.txt`), `${f.id} has its licence beside it`);
  }
  const listed = new Set(L.FONTS.flatMap((f) => [`${f.id}.css`, `${f.id.toUpperCase()}-LICENSE.txt`]));
  for (const f of files) assert(listed.has(f), `fonts/${f} is not in L.FONTS`);
  say(`${L.FONTS.length} fonts: stylesheets and licences`);
}

// ---------------------------------------------------------------- the catalogue
{
  const wants = [];
  const fnsOf = (o) => Object.keys(o).filter((k) => typeof o[k] === 'function');
  const NAMESPACES = ['colour', 'palettes', 'shapes', 'props', 'three', 'tex', 'path', 'draw'];
  for (const k of Object.keys(L)) if (!NAMESPACES.includes(k)) wants.push(`L.${k}`);
  for (const ns of NAMESPACES) for (const k of Object.keys(L[ns])) wants.push(`L.${ns}.${k}`);
  for (const k of Object.getOwnPropertyNames(L.shapes.Mesh.prototype)) if (k !== 'constructor' && typeof Object.getOwnPropertyDescriptor(L.shapes.Mesh.prototype, k).value === 'function') wants.push(`m.${k}(`);
  for (const k of fnsOf(L.rng(1))) wants.push(`r.${k}(`);
  for (const k of Object.keys(L.noise(1))) wants.push(`n.${k}(`);
  for (const k of Object.keys(L.particles())) wants.push(`fx.${k}`);
  for (const k of ['PRESETS', 'SHAPES']) wants.push(`L.particles.${k}`);
  for (const k of Object.keys(L.particles.PRESETS)) wants.push(`\`${k}\``);
  for (const f of L.FONTS) wants.push(`\`${f.id}\``);
  const missing = wants.filter((w) => !INDEX.includes(w));
  assert.deepStrictEqual(missing, [], `INDEX.md does not mention: ${missing.join(', ')}`);
  // and everything INDEX.md names must exist
  const stale = [];
  for (const [, ns, k] of INDEX.matchAll(/`[^`]*?\bL\.([A-Za-z]+)(?:\.([A-Za-z0-9]+))?/g)) {
    if (!(ns in L)) stale.push(`L.${ns}`);
    else if (k && !(k in L[ns])) stale.push(`L.${ns}.${k}`);
  }
  assert.deepStrictEqual([...new Set(stale)], [], `INDEX.md names things that are not there: ${stale.join(', ')}`);
  for (const file of L.FILES) assert(fs.existsSync(path.join(LIB, `${file}.js`)), `L.FILES names ${file}.js`);
  for (const f of fs.readdirSync(LIB)) if (f.endsWith('.js')) assert(L.FILES.includes(f.replace('.js', '')) || f === 'core.js', `${f} is not in L.FILES (core.js NEEDS)`);
  say(`INDEX.md: all ${wants.length} names listed, none stale`);
}
say(`Node part: ${Date.now() - t0} ms`);

// ---------------------------------------------------------------- the browser
const args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
run(
  'library',
  async (page, { shot }) => {
    // inside the app, the way a game loads it
    const inApp = await page.evaluate(async () => {
      await WorkGames.kit.script('games/_shared/library/core.js');
      const L = WorkGames.library;
      await L.load('props', 'three', 'canvas', 'particles', 'palettes');
      const family = await L.font('bebas-neue');
      const scripts = [...document.scripts].map((s) => s.getAttribute('src')).filter((s) => s && s.includes('library/'));
      return { family, ready: document.fonts.check(`400 20px "${family}"`), scripts, has: ['props', 'three', 'tex', 'path', 'particles', 'palettes'].filter((k) => !L[k]) };
    });
    assert.strictEqual(inApp.family, 'Bebas Neue');
    assert(inApp.ready, 'L.font resolves once the font can be drawn');
    assert.deepStrictEqual(inApp.has, [], 'L.load loaded every file asked for');
    assert.strictEqual(new Set(inApp.scripts).size, inApp.scripts.length, 'each file loaded once');
    assert(inApp.scripts.includes('games/_shared/library/shapes.js') && inApp.scripts.includes('games/_shared/library/textures.js'), 'L.load loaded what the files need');

    await page.goto(PAGE);
    await page.evaluate(() => window.gallery.ready);
    await page.evaluate(() => (window.galleryStop = true));
    const tiles = await page.evaluate(() => window.gallery.tiles.map((t) => `${t.section}/${t.name}`));
    const expect = [
      ...L.palettes.list.map((p) => `palettes/${p.name}`),
      ...L.tex.PAINTERS.map((n) => `textures/${n}`),
      ...Object.keys(L.particles.PRESETS).map((n) => `particles/${n}`),
      ...PROPS.map((n) => `props/${n}`),
      'props/scatter',
      ...L.FONTS.map((f) => `fonts/${f.id}`),
      ...Object.keys(L.path).map((n) => `drawing/${n}`),
      ...Object.keys(L.draw).map((n) => `drawing/${n}`),
      ...['box', 'cylinder', 'cone', 'sphere', 'ico', 'rock', 'lathe', 'extrude', 'tube', 'loft', 'plane', 'torus'].map((n) => `shapes/${n}`),
    ];
    const absent = expect.filter((e) => !tiles.includes(e));
    assert.deepStrictEqual(absent, [], `the gallery has no tile for ${absent.join(', ')}`);

    // every particle preset just after a burst, then every tile with a canvas must have drawn something
    await page.evaluate(() => window.gallery.tick(1.45));
    const drawn = await page.evaluate(() => window.gallery.drawn());
    const blank = drawn.filter((d) => (d.section === 'textures' ? false : d.ink < (d.section === 'particles' ? 0.0005 : 0.01)));
    assert.deepStrictEqual(blank, [], `tiles that drew nothing: ${blank.map((b) => `${b.section}/${b.name}`).join(', ')}`);
    const props3d = drawn.filter((d) => d.section === 'props' || d.section === 'shapes');
    assert(props3d.length >= PROPS.length + 12 && props3d.every((d) => d.ink > 0.02), 'every 3D tile shows its shape');

    const fonts = await page.evaluate(() => WorkGames.library.FONTS.flatMap((f) => f.weights.map((w) => [`${f.id} ${w}`, document.fonts.check(`${w} 20px "${f.family}"`)])));
    const unloaded = fonts.filter(([, ok]) => !ok).map(([n]) => n);
    assert.deepStrictEqual(unloaded, [], `fonts that did not load: ${unloaded.join(', ')}`);

    await page.evaluate(() => ['car', 'figure', 'critter', 'chest'].forEach((n) => window.gallery.pose(n, 0.7)));
    await page.selectOption('#palette', 'volcano');
    await page.fill('#find', 'tree');
    const found = await page.evaluate(() => window.gallery.tiles.filter((t) => !t.el.hidden).map((t) => t.name));
    assert(found.includes('tree') && found.includes('deadTree') && !found.includes('crate'), 'find narrows the tiles');
    await page.fill('#find', '');
    for (const id of ['palettes', 'textures', 'drawing', 'particles', 'shapes', 'props', 'fonts']) {
      await page.evaluate((s) => document.getElementById(s).scrollIntoView(), id);
      await shot(id);
    }
    say(`browser part: ${tiles.length} tiles, all drawn`);
  },
  { args, viewport: { width: 1400, height: 900 } },
);
