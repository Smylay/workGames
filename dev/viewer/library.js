// The asset library's gallery (library.html): every palette, texture, shape, particle, prop and font, drawn with the call
// that makes it. Its tiles come from the library's own lists, so a new painter, preset, prop, palette or font shows up
// here without changing this file; a new 3D shape or 2D path needs a line in SHAPES or PATHS below.
//
// window.gallery: { ready, tiles: [{ section, name, code, el, canvas }], tick(seconds), drawn() } for the test.
(function () {
  'use strict';
  const L = WorkGames.library;
  const S = L.shapes;
  const main = document.getElementById('main');
  const tiles = [];
  let P = L.palettes.list[0];

  // ---------------------------------------------------------------- page
  const el = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'style') e.style.cssText = v;
      else if (k === 'text') e.textContent = v;
      else e.setAttribute(k, v);
    }
    e.append(...kids);
    return e;
  };
  const sections = {};
  function section(id, title, blurb, wide) {
    const grid = el('div', { class: wide ? 'grid wide' : 'grid' });
    const p = el('p');
    p.innerHTML = blurb;
    main.append(el('h2', { id, text: title }), p, grid);
    document.getElementById('nav').append(el('a', { href: `#${id}`, text: title }));
    sections[id] = grid;
    return grid;
  }
  function tile(sec, name, code, body, note) {
    const c = el('code', { tabindex: '0', title: 'Copy', text: code });
    const cap = el('figcaption', {}, el('b', { text: name }), c);
    if (note) cap.append(el('span', { text: note }));
    const fig = el('figure', { 'data-find': `${name} ${code} ${note || ''}`.toLowerCase() }, body, cap);
    sections[sec].append(fig);
    const t = { section: sec, name, code, el: fig, canvas: body.tagName === 'CANVAS' ? body : null };
    tiles.push(t);
    return t;
  }
  const toast = document.getElementById('toast');
  document.addEventListener('click', (e) => {
    const c = e.target.closest('code');
    if (!c || !c.closest('figure')) return;
    const say = (m) => {
      toast.textContent = m;
      toast.classList.add('on');
      setTimeout(() => toast.classList.remove('on'), 1100);
    };
    if (navigator.clipboard) navigator.clipboard.writeText(c.textContent).then(() => say('Copied'), () => say('Select it and copy'));
    else say('Select it and copy');
  });
  document.getElementById('find').addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    for (const t of tiles) t.el.hidden = !!q && !t.el.dataset.find.includes(q);
    count();
  });
  const count = () => (document.getElementById('count').textContent = `${tiles.filter((t) => !t.el.hidden).length} of ${tiles.length}`);
  const pick = document.getElementById('palette');
  pick.append(el('option', { value: '', text: 'Their own colours' }));
  for (const p of L.palettes.list) pick.append(el('option', { value: p.id, text: `${p.name} (${p.id})` }));
  pick.addEventListener('change', () => {
    P = L.palettes[pick.value] || L.palettes.list[0];
    paint2d();
  });

  // ---------------------------------------------------------------- palettes
  section('palettes', 'Palettes', '<code>L.palettes.&lt;id&gt;</code>: the same roles in every one (bg, surface, ink, muted, dark, mid, light, accent, accent2, good, bad, and a ramp of six), so a game can swap them.');
  for (const p of L.palettes.list) {
    const sw = el('div', { class: 'swatches' });
    for (const r of L.palettes.ROLES) sw.append(el('div', { title: `${r} ${p[r]}`, style: `background:${p[r]}` }));
    const ramp = el('div', { class: 'ramp' });
    for (const c of p.ramp) ramp.append(el('div', { title: c, style: `background:${c}` }));
    const box = el('div', {}, sw, ramp);
    const fig = tile('palettes', p.name, `L.palettes.${p.id}`, box, p.mood);
    fig.el.querySelector('figcaption').style.cssText = `background:${p.bg};color:${p.ink}`;
  }

  // ---------------------------------------------------------------- textures
  section('textures', 'Textures', '<code>L.tex.&lt;name&gt;(o)</code>: painted in code, and each tiles without a seam (shown here twice across and down). The palette picker repaints them in its colours.');
  const texTiles = [];
  for (const name of L.tex.PAINTERS) texTiles.push({ name, t: tile('textures', name, `L.tex.${name}({ size: 128, seed: 1 })`, el('canvas', { width: 256, height: 256 })) });
  const extraTex = [
    ['normalMap', 'L.tex.normalMap(L.tex.stone(), { strength: 3 })', 'a normal map from any texture’s height'],
    ['recolour', 'L.tex.recolour(L.tex.rock(), P.ramp)', 'the same texture in a palette’s ramp'],
    ['tint', "L.tex.tint(L.tex.planks(), '#3c7fe0', 0.3)", 'a colour mixed over a texture'],
  ];
  for (const [name, code, note] of extraTex) texTiles.push({ name, t: tile('textures', name, code, el('canvas', { width: 256, height: 256 }), note) });

  // ---------------------------------------------------------------- 2D
  section('drawing', '2D drawing', '<code>L.path.*</code> make a path to fill or stroke; <code>L.draw.*</code> fill it; <code>L.sheet</code> packs sprites into one picture. Needs canvas.js.');
  const PATHS = [
    ['roundRect', 'L.path.roundRect(ctx, 30, 30, 140, 100, 18)', (c) => (L.path.roundRect(c, 30, 30, 140, 100, 18), c.fill())],
    ['polygon', 'L.path.polygon(ctx, 100, 80, 6, 60)', (c) => (L.path.polygon(c, 100, 80, 6, 60), c.fill())],
    ['star', 'L.path.star(ctx, 100, 82, 5, 66, 28)', (c) => (L.path.star(c, 100, 82, 5, 66, 28), c.fill())],
    ['gear', 'L.path.gear(ctx, 100, 80, 12, 62)', (c) => (L.path.gear(c, 100, 80, 12, 62), c.fill('evenodd'))],
    ['blob', 'L.path.blob(ctx, 100, 80, 60, { seed: 3 })', (c) => (L.path.blob(c, 100, 80, 60, { seed: 3 }), c.fill())],
    ['heart', 'L.path.heart(ctx, 100, 82, 120)', (c) => (L.path.heart(c, 100, 82, 120), c.fill())],
    ['arrow', 'L.path.arrow(ctx, 30, 120, 170, 40, 16)', (c) => (L.path.arrow(c, 30, 120, 170, 40, 16), c.fill())],
    ['cloud', 'L.path.cloud(ctx, 100, 120, 170, { seed: 2 })', (c) => (L.path.cloud(c, 100, 120, 170, { seed: 2 }), c.fill())],
    ['burst', 'L.path.burst(ctx, 100, 80, 16, 30, 76)', (c) => (L.path.burst(c, 100, 80, 16, 30, 76), c.fill())],
    ['ring', 'L.path.ring(ctx, 100, 80, 64, 38)', (c) => (L.path.ring(c, 100, 80, 64, 38), c.fill('evenodd'))],
    ['wave', 'L.path.wave(ctx, 20, 80, 160, 22, 2.5)', (c) => (L.path.wave(c, 20, 80, 160, 22, 2.5), (c.lineWidth = 10), (c.lineCap = 'round'), c.stroke())],
  ];
  const DRAWS = [
    ['gradient', 'L.draw.gradient(ctx, 0, 0, 0, 160, P.ramp)', (c) => ((c.fillStyle = L.draw.gradient(c, 0, 0, 0, 160, P.ramp)), c.fillRect(20, 15, 160, 130))],
    ['radial', 'L.draw.radial(ctx, 100, 80, 70, [P.light, P.accent, P.dark])', (c) => ((c.fillStyle = L.draw.radial(c, 90, 66, 70, [P.light, P.accent, P.dark])), c.beginPath(), c.arc(100, 80, 64, 0, L.TAU), c.fill())],
    ['glow', 'L.draw.glow(ctx, P.accent, 24, () => ctx.fill())', (c) => L.draw.glow(c, P.accent, 24, () => (L.path.star(c, 100, 82, 5, 54, 24), (c.fillStyle = P.light), c.fill()))],
    ['raised', 'L.draw.raised(ctx, shape, P.accent, { depth: 6 })', (c) => {
      const p = new Path2D();
      L.path.roundRect(p, 40, 30, 120, 100, 20);
      L.draw.raised(c, p, P.accent, { depth: 6 });
    }],
    ['text', "L.draw.text(ctx, 'Level 3', 100, 80, { font: '\"Bebas Neue\"', weight: 400, size: 72, fill: P.light, stroke: P.dark, max: 170 })", (c) => L.draw.text(c, 'Level 3', 100, 84, { font: '"Bebas Neue"', weight: 400, size: 72, fill: P.light, stroke: P.dark, max: 170, shadow: '#0008' })],
    ['pattern', 'ctx.fillStyle = L.pattern(ctx, L.tex.brick({ size: 64 }))', (c) => ((c.fillStyle = L.pattern(c, L.tex.brick({ size: 64, colours: [P.dark, P.mid] }))), L.path.roundRect(c, 20, 15, 160, 130, 14), c.fill())],
    ['sheet', "const sheet = L.sheet({ star, gear, heart }); sheet.draw(ctx, 'star', x, y)", null],
    ['sprite', 'L.sprite(32, 32, (ctx, w, h) => { … })', null],
  ];
  const drawTiles = [];
  for (const [name, code, fn] of [...PATHS, ...DRAWS]) drawTiles.push({ name, fn, t: tile('drawing', name, code, el('canvas', { width: 200, height: 160 })) });

  function paint2d() {
    for (const { name, t } of texTiles) {
      const colours = [P.dark, P.mid, P.light];
      const tex = name === 'normalMap' ? L.tex.normalMap(L.tex.stone({ size: 128 }), { strength: 3 }) : name === 'recolour' ? L.tex.recolour(L.tex.rock({ size: 128 }), P.ramp) : name === 'tint' ? L.tex.tint(L.tex.planks({ size: 128 }), P.accent, 0.3) : L.tex[name]({ size: 128, seed: 1, ...(pick.value ? { colours } : {}) });
      const ctx = t.canvas.getContext('2d');
      ctx.fillStyle = L.pattern(ctx, tex);
      ctx.fillRect(0, 0, 256, 256);
    }
    for (const { name, fn, t } of drawTiles) {
      const ctx = t.canvas.getContext('2d');
      ctx.clearRect(0, 0, 200, 160);
      ctx.fillStyle = P.bg;
      ctx.fillRect(0, 0, 200, 160);
      ctx.fillStyle = P.accent;
      ctx.strokeStyle = P.accent2;
      if (fn) fn(ctx);
      else if (name === 'sheet' || name === 'sprite') {
        const mk = (draw) => L.sprite(56, 56, (c) => {
          c.fillStyle = P.accent;
          draw(c);
        });
        const sh = L.sheet({ star: mk((c) => (L.path.star(c, 28, 29, 5, 26, 11), c.fill())), gear: mk((c) => (L.path.gear(c, 28, 28, 9, 26), c.fill('evenodd'))), heart: mk((c) => (L.path.heart(c, 28, 30, 50), c.fill())), drop: mk((c) => (L.path.blob(c, 28, 28, 22, { seed: 5 }), c.fill())) }, { width: 130 });
        if (name === 'sheet') ctx.drawImage(sh.canvas, 100 - sh.canvas.width / 2, 80 - sh.canvas.height / 2);
        else ['star', 'gear', 'heart', 'drop'].forEach((n, i) => sh.draw(ctx, n, 40 + i * 40, 80, { scale: 0.6 + i * 0.15, turn: i * 0.4 }));
      }
    }
    for (const f of fxTiles) f.bg = P.ramp[0];
  }

  // ---------------------------------------------------------------- particles
  section('particles', 'Particles', '<code>L.particles({ seed })</code>, then <code>fx.burst(preset, x, y, changes)</code> or <code>fx.spout(preset, area)</code>, and <code>fx.step(dt); fx.draw(ctx)</code> each frame. Seeded: the same calls give the same sparks.');
  const fxTiles = [];
  const FALLING = ['rain', 'snow', 'leaves'];
  for (const name of Object.keys(L.particles.PRESETS)) {
    const spout = FALLING.includes(name);
    const code = spout ? `fx.spout('${name}', { x: 0, y: -10, w: 240, rate: ${name === 'rain' ? 200 : 25} })` : `fx.burst('${name}', x, y)`;
    const t = tile('particles', name, code, el('canvas', { width: 240, height: 160 }));
    const fx = L.particles({ seed: fxTiles.length + 1 });
    if (spout) fx.spout(name, { x: -20, y: -10, w: 280, rate: name === 'rain' ? 200 : 25 });
    fxTiles.push({ name, t, fx, spout, wait: 0, bg: P.ramp[0] });
  }
  const UPWARD = ['embers', 'smoke', 'bubbles', 'confetti', 'splash', 'dust'];
  function stepFx(dt) {
    for (const f of fxTiles) {
      f.wait -= dt;
      if (!f.spout && f.wait <= 0) {
        f.wait = 1.4;
        f.fx.burst(f.name, 120, UPWARD.includes(f.name) ? 130 : 75);
      }
      f.fx.step(dt);
    }
  }
  function drawFx() {
    for (const f of fxTiles) {
      const ctx = f.t.canvas.getContext('2d');
      ctx.fillStyle = f.bg;
      ctx.fillRect(0, 0, 240, 160);
      f.fx.draw(ctx);
    }
  }

  // ---------------------------------------------------------------- 3D
  section('shapes', '3D shapes', '<code>L.shapes.*</code> (here <code>S</code>): meshes with no engine, centred on x and z and standing on y = 0, coloured per corner. <code>L.three.object(THREE, mesh, material)</code> puts one in a scene.');
  const spiral = [];
  for (let i = 0; i <= 40; i++) spiral.push([Math.cos(i * 0.4) * 0.6, i * 0.04, Math.sin(i * 0.4) * 0.6]);
  const starShape = [];
  for (let i = 0; i < 10; i++) starShape.push([Math.cos((i / 10) * L.TAU + Math.PI / 2) * (i % 2 ? 0.35 : 0.8), 0.8 + Math.sin((i / 10) * L.TAU + Math.PI / 2) * (i % 2 ? 0.35 : 0.8)]);
  const rings = [0, 0.5, 1, 1.5, 2].map((z, j) => [...Array(8).keys()].map((i) => {
    const a = (i / 8) * L.TAU;
    const k = 0.4 + Math.sin((j / 4) * Math.PI) * 0.4;
    return [Math.cos(a) * k * 1.2, 0.6 + Math.sin(a) * k * 0.6, z - 1];
  }));
  const SHAPES = [
    ['box', "S.box([1.6, 1, 1], { colour: '#c86a3a', top: '#e8a060' })", () => S.box([1.6, 1, 1], { colour: '#c86a3a', top: '#e8a060' })],
    ['cylinder', "S.cylinder(0.6, 0.4, 1.4, { sides: 10, colour: '#4a8ac8' })", () => S.cylinder(0.6, 0.4, 1.4, { sides: 10, colour: '#4a8ac8' }).flat()],
    ['cone', "S.cone(0.7, 1.5, { sides: 8, colour: '#5aa84a' }).flat()", () => S.cone(0.7, 1.5, { sides: 8, colour: '#5aa84a' }).flat()],
    ['sphere', "S.sphere(0.7, { colour: '#e8c84a' })", () => S.sphere(0.7, { colour: '#e8c84a' })],
    ['ico', "S.ico(0.7, { detail: 1, colour: '#a86ac8' }).flat()", () => S.ico(0.7, { detail: 1, colour: '#a86ac8' }).flat()],
    ['rock', "S.rock(0.8, { seed: 4, colour: '#8a8680' })", () => S.rock(0.8, { seed: 4, colour: '#8a8680' })],
    ['lathe', "S.lathe([[0, 0], [0.45, 0], [0.6, 0.6], [0.25, 1.1], [0.32, 1.5], [0, 1.5]], { colour: '#3aa8a0' })", () => S.lathe([[0, 0], [0.45, 0], [0.6, 0.6], [0.25, 1.1], [0.32, 1.5], [0, 1.5]], { colour: '#3aa8a0' })],
    ['extrude', "S.extrude(starPoints, 0.3, { colour: '#f2c14e', side: '#c8902a' })", () => S.extrude(starShape, 0.3, { colour: '#f2c14e', side: '#c8902a' })],
    ['tube', "S.tube(spiralPoints, (t) => 0.12 - t * 0.08, { colour: '#e86a8a' })", () => S.tube(spiral, (t) => 0.12 - t * 0.08, { colour: '#e86a8a' })],
    ['loft', "S.loft(rings, { colour: '#6a9ae8', flat: true })", () => S.loft(rings, { colour: '#6a9ae8', flat: true }).stand()],
    ['plane', "S.plane(4, 4, { segments: 24, height: (x, z) => Math.sin(x * 2) * Math.cos(z * 2) * 0.3 })", () => S.plane(4, 4, { segments: 24, height: (x, z) => Math.sin(x * 2) * Math.cos(z * 2) * 0.3, colour: (x, y) => L.colour.mix('#2f6a4a', '#c8e08a', y / 0.6 + 0.5) }).flat().stand()],
    ['torus', "S.torus(0.6, 0.22, { colour: '#c84a4a' })", () => S.torus(0.6, 0.22, { colour: '#c84a4a' })],
    ['join', "S.join(S.box([1, 1, 1]), [S.cone(0.75, 0.8), { at: [0, 1, 0], turn: Math.PI / 4 }])", () => S.join(S.box([1, 1, 1], { colour: '#e8dcc4' }), [S.cone(0.75, 0.8, { sides: 4, colour: '#a8442e' }), { at: [0, 1, 0], turn: Math.PI / 4 }]).flat()],
  ];
  const view3d = [];
  for (const [name, code, make] of SHAPES) view3d.push({ make, t: tile('shapes', name, code, el('canvas', { width: 320, height: 240 })) });

  section('props', '3D props', '<code>L.props.&lt;name&gt;(o)</code>: low-poly things in metres, facing +z, in plain colours that <code>o.colours</code> changes. Point at one that has moving parts (<code>mesh.parts</code>) to see them move.');
  const HELPERS = ['spots', 'twoSided', 'strip'];
  const POSES = {
    car: (p, t) => ['wheelFL', 'wheelFR', 'wheelRL', 'wheelRR'].forEach((w) => (p[w].rotation.x = t * 6)),
    figure: (p, t) => {
      const s = Math.sin(t * 5) * 0.55;
      p.legL.rotation.x = s;
      p.legR.rotation.x = -s;
      p.armL.rotation.x = -s * 0.8;
      p.armR.rotation.x = s * 0.8;
      p.head.rotation.x = Math.sin(t * 2.5) * 0.1;
    },
    critter: (p, t) => {
      const s = Math.sin(t * 7) * 0.5;
      p.legFL.rotation.x = p.legRR.rotation.x = s;
      p.legFR.rotation.x = p.legRL.rotation.x = -s;
      p.tail.rotation.y = Math.sin(t * 9) * 0.5;
      p.head.rotation.x = Math.sin(t * 3) * 0.15;
    },
    chest: (p, t) => (p.lid.rotation.x = -(0.5 - 0.5 * Math.cos(t * 1.5)) * 1.9),
  };
  for (const name of Object.keys(L.props)) {
    if (HELPERS.includes(name)) continue;
    const isScatter = name === 'scatter';
    const code = isScatter ? 'L.props.scatter((r) => L.props.pine({ seed: r.int(1, 1e6), height: r.range(4, 7) }), { count: 24, area: 9, gap: 2.2, seed: 3 })' : `L.props.${name}({ seed: 1 })`;
    const make = isScatter ? () => L.props.scatter((r) => L.props.pine({ seed: r.int(1, 1e6), height: r.range(4, 7) }), { count: 24, area: 9, gap: 2.2, seed: 3 }) : () => L.props[name]({ seed: 1 });
    const parts = isScatter ? '' : Object.keys(make().parts || {}).join(', ');
    view3d.push({ make, pose: POSES[name], t: tile('props', name, code, el('canvas', { width: 320, height: 240 }), parts ? `parts: ${parts}` : '') });
  }

  let three = null;
  function setup3d() {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 240;
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
      renderer.setClearColor(0x000000, 0);
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8070, 0.75));
      const sun = new THREE.DirectionalLight(0xffffff, 0.85);
      sun.position.set(-3, 6, 5);
      scene.add(sun);
      const camera = new THREE.PerspectiveCamera(32, 320 / 240, 0.05, 500);
      return { renderer, scene, camera, material: L.three.material(THREE) };
    } catch (e) {
      document.getElementById('note').textContent = 'No WebGL here, so the 3D tiles are blank.';
      return null;
    }
  }
  function render3d(v, time = 0) {
    if (!three) return;
    if (!v.object) {
      const mesh = v.make();
      v.bounds = mesh.bounds();
      v.object = L.three.object(THREE, mesh, three.material);
    }
    const { renderer, scene, camera } = three;
    if (v.pose) v.pose(v.object.userData.parts, time);
    scene.add(v.object);
    const [sx, sy, sz] = v.bounds.size;
    const mid = [(v.bounds.min[0] + v.bounds.max[0]) / 2, (v.bounds.min[1] + v.bounds.max[1]) / 2, (v.bounds.min[2] + v.bounds.max[2]) / 2];
    const r = Math.max(0.3, Math.hypot(sx, sy, sz) / 2);
    const d = (r / Math.sin((camera.fov * Math.PI) / 360)) * 1.08;
    camera.position.set(mid[0] + d * 0.55, mid[1] + d * 0.38, mid[2] + d * 0.74);
    camera.lookAt(mid[0], mid[1], mid[2]);
    renderer.render(scene, camera);
    scene.remove(v.object);
    const ctx = v.t.canvas.getContext('2d');
    ctx.fillStyle = L.draw.gradient(ctx, 0, 0, 0, 240, ['#2a3240', '#161a22']);
    ctx.fillRect(0, 0, 320, 240);
    ctx.drawImage(renderer.domElement, 0, 0);
  }

  // ---------------------------------------------------------------- fonts
  section('fonts', 'Fonts', '<code>const family = await L.font(id)</code> loads <code>fonts/&lt;id&gt;.css</code>; then use the family in CSS or on a canvas. All SIL Open Font License, cut to the letters the games use.', true);
  // wait for each stylesheet before asking for its font: asked too early, the browser finds no such font and says it is ready
  const sheets = L.FONTS.map((f) => new Promise((resolve, reject) => {
    const link = el('link', { rel: 'stylesheet', href: `../../games/_shared/library/fonts/${f.id}.css` });
    link.onload = resolve;
    link.onerror = () => reject(new Error(`No stylesheet for the font ${f.id}`));
    document.head.append(link);
  }));
  for (const f of L.FONTS) {
    const box = el('div', { class: 'sample' });
    for (const w of f.weights) box.append(el('div', { class: 'big', style: `font-family:"${f.family}";font-weight:${w}`, text: `${f.family} ${w}` }));
    box.append(el('div', { class: 'small', style: `font-family:"${f.family}";font-weight:${f.weights[0]}`, text: 'The quick brown fox jumps over 0123456789 & ?!' }));
    tile('fonts', f.id, `await L.font('${f.id}')  // "${f.family}"`, box, f.use);
  }

  // ---------------------------------------------------------------- go
  const ready = (async () => {
    await Promise.all(sheets);
    await Promise.all(L.FONTS.flatMap((f) => f.weights.map((w) => document.fonts.load(`${w} 16px "${f.family}"`))));
    paint2d();
    three = setup3d();
    for (const v of view3d) render3d(v);
    stepFx(0.5);
    drawFx();
    count();
  })();

  let last = performance.now();
  let hovered = null;
  let clock = 0;
  for (const v of view3d) {
    if (!v.pose) continue;
    v.t.el.addEventListener('pointerenter', () => (hovered = v));
    v.t.el.addEventListener('pointerleave', () => {
      if (hovered === v) hovered = null;
      render3d(v, 0);
    });
  }
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!window.galleryStop) {
      clock += dt;
      stepFx(dt);
      drawFx();
      if (hovered) render3d(hovered, clock);
    }
    requestAnimationFrame(frame);
  }
  ready.then(() => requestAnimationFrame(frame));

  window.gallery = {
    ready,
    tiles,
    /** Move the particles on by some seconds, in steps of a sixtieth, and draw them. */
    tick(seconds) {
      for (let t = 0; t < seconds; t += 1 / 60) stepFx(1 / 60);
      drawFx();
    },
    /** Pose and draw a 3D tile at a time (for parts). */
    pose(name, time) {
      const v = view3d.find((x) => x.t.name === name);
      render3d(v, time);
    },
    /** For each tile with a canvas, the share of pixels that differ from its corner pixel (0 means it drew nothing). */
    drawn() {
      return tiles.filter((t) => t.canvas).map((t) => {
        const c = t.canvas;
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let diff = 0;
        for (let i = 0; i < d.length; i += 16) if (Math.abs(d[i] - d[0]) + Math.abs(d[i + 1] - d[1]) + Math.abs(d[i + 2] - d[2]) > 24) diff++;
        return { section: t.section, name: t.name, ink: diff / (d.length / 16) };
      });
    },
  };
})();
