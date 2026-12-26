# The asset library

Building blocks for game art, shared by every game: dice, noise, colours, palettes, 3D shapes and props, textures, 2D shapes, particles and fonts. They have no style of their own. A game gives them its colours and sizes and keeps its own look. Read this file before you write art code for a game, and take what is here instead of writing it again. The gallery `dev/viewer/library.html` draws all of it: double-click it.

## Rules

- **Never change what an existing call gives for the same arguments.** Games already use these, and their pictures would change. Add an option with a default that keeps the old result, or a new name.
- **No style in here.** Colours, sizes and counts are options. A thing that only fits one game's look stays in that game.
- **Add, don't copy.** When a game needs a building block that others could use (a new prop, painter, path, preset or palette), put it here, not in the game: a line in this file, then `node dev/tests/t-library.cjs`. The gallery and the test find new painters, presets, props, palettes and fonts by themselves. A new 3D shape or 2D path needs a line in `SHAPES` or `PATHS` in `dev/viewer/library.js`.
- Plain scripts that work from `file://`, like the rest of the app. Everything except `canvas.js` also runs in Node, so rules and tests can use it.
- Seeded: anything random takes `seed` and uses `L.rng`, never `Math.random`.

## Loading

```js
await kit.script('games/_shared/library/core.js');
const L = WorkGames.library;
await L.load('props', 'three', 'canvas');   // and what they need, once each
const family = await L.font('bebas-neue');  // fonts/bebas-neue.css; resolves when it can be drawn
```

The files are `core` (always first), `palettes`, `shapes`, `props` (needs shapes), `three` (needs shapes), `textures`, `canvas` (needs textures) and `particles`. In Node, `require` them in that order. `three` needs `games/_shared/vendor/three.min.js` loaded too.

Units: metres in 3D (y up, a front faces +z), pixels in 2D, seconds and radians everywhere. Colours are `'#rrggbb'`.

## core.js: dice, noise, maths, colours

| Call | What it gives |
| --- | --- |
| `L.rng(seed)` | Dice, number or string seed: `r()` in [0, 1), `r.range(a, b)`, `r.int(a, b)` (inclusive), `r.pick(list)`, `r.chance(p)`, `r.sign()`, `r.gauss()`, `r.shuffle(list)` (a copy), `r.fork(label)` (independent dice for one part of the job) |
| `L.hash(...parts)` | A 32-bit number from any numbers and strings: one roll per tile, brick or star |
| `L.noise(seed)` | Noise `n`. Lattice units; `period` (a number or `[x, y]`) makes it tile. `n.perlin(x, y, period)` −1 to 1. `n.fbm(x, y, { octaves, period, gain, lacunarity })` 0 to 1. `n.ridge(x, y, o)` crests. `n.warp(x, y, { amount, period })` swirls. `n.worley(x, y, { period, jitter })` cells: `{ f1, f2, id, cx, cy }`. `n.value3(x, y, z)` and `n.fbm3(x, y, z, octaves)` in 3D |
| `L.clamp(v, a, b)`, `L.lerp(a, b, t)`, `L.smoothstep(a, b, v)`, `L.remap(v, a, b, c, d)`, `L.fract(v)`, `L.mod(v, m)`, `L.TAU` | Maths |
| `L.colour.mix(a, b, t)`, `L.colour.shade(c, amount)` | In between; lighter (> 0) or darker (< 0) |
| `L.colour.hue(c, degrees, saturation)` | Turned round the colour wheel |
| `L.colour.ramp(colours)` | A gradient `f(t)` through a list (or `[t, colour]` pairs); `f.rgb(t)` gives [r, g, b] fast |
| `L.colour.alpha(c, a)` | `'rgba(…)'` for a canvas |
| `L.colour.rgb(c)`, `L.colour.hex([r, g, b])`, `L.colour.unit(c)`, `L.colour.linear(c)` | Conversions: 0–255, '#hex', 0–1, linear light (three.js with sRGB output) |
| `L.colour.contrast(a, b)` | Readability, 1 to 21 (text wants 4.5) |
| `L.load(...files)`, `L.font(id)`, `L.FONTS`, `L.FILES` | Loading (above). `L.FONTS` lists the fonts; `L.FILES` the files |

## palettes.js: palettes with the same roles

Every palette has `bg`, `surface`, `ink` (readable on both, tested), `muted`, `dark`, `mid`, `light`, `accent`, `accent2` (the other side), `good`, `bad` and a `ramp` of six from dark to light. A game written against one can wear any other.

| Call | Mood |
| --- | --- |
| `L.palettes.meadow` | spring fields in the morning |
| `L.palettes.desert` | hot sand at noon |
| `L.palettes.arctic` | cold and clear |
| `L.palettes.reef` | a shallow tropical sea |
| `L.palettes.abyss` | deep sea, and things that glow (dark) |
| `L.palettes.volcano` | basalt and lava (dark) |
| `L.palettes.neon` | a dark city in neon (dark) |
| `L.palettes.autumn` | autumn woods (dark) |
| `L.palettes.candy` | pastel and bright |
| `L.palettes.noir` | black and white, with one red (dark) |
| `L.palettes.parchment` | old maps and brown ink |
| `L.palettes.jungle` | deep green and humid (dark) |
| `L.palettes.space` | stars and far nebulae (dark) |
| `L.palettes.blossom` | cherry trees in spring |
| `L.palettes.foundry` | iron, brass and soot (dark) |
| `L.palettes.toybox` | primary colours, plastic and paint |
| `L.palettes.make(base, changes)`, `L.palettes.turn(base, degrees, saturation)` | A palette with some roles changed; one turned round the colour wheel |
| `L.palettes.list`, `L.palettes.ROLES` | Every palette; the role names |

## shapes.js: 3D meshes with no engine

Every shape is centred on x and z and stands on y = 0, so stacking means adding heights. Options always take `colour`.

| Call | Shape |
| --- | --- |
| `L.shapes.box([w, h, d], { top, bottom })` | Box; `top` and `bottom` are face colours |
| `L.shapes.cylinder(rBottom, rTop, h, { sides, caps, top })` | Cylinder, or a cone when rTop is 0 |
| `L.shapes.cone(r, h, { sides })` | Cone |
| `L.shapes.sphere(r, { segments, rings })` | Smooth ball, from y = 0 to 2r |
| `L.shapes.ico(r, { detail })` | Geodesic ball (even triangles; `.flat()` for low-poly) |
| `L.shapes.rock(r, { seed, rough, squash, cut, detail })` | Lumpy faceted rock with a flat underside |
| `L.shapes.lathe([[r, y], …], { sides, flat })` | Turned profile: vases, bottles, pawns, domes |
| `L.shapes.extrude([[x, y], …], depth, { side })` | Flat outline pushed out along z (concave works: arches, stars, letters) |
| `L.shapes.tube(path, radius or fn(t), { sides, closed, caps })` | Tube along [x, y, z] points: branches, pipes, ropes, tails |
| `L.shapes.loft(rings, { closed, caps, flat })` | Skin over rings of points: hulls, bodies |
| `L.shapes.plane(w, d, { segments, height: (x, z) => y, colour: c or fn })` | Ground or terrain patch |
| `L.shapes.torus(R, r, { sides, rings })` | Ring lying flat |
| `L.shapes.join(a, [b, t], …)` | Several meshes as one |
| `L.shapes.mesh()`, `L.shapes.Mesh` | An empty mesh to build by hand; the class |
| `L.shapes.matrix(t)`, `L.shapes.triangulate(points)` | A transform's `point` and `normal`; ear clipping of a flat outline |

A transform `t` is `{ at: [x, y, z], rot: [x, y, z], turn, scale: n or [x, y, z] }`. Rotation is about x, then z, then y; `turn` adds to y.

A mesh `m` has `m.pos`, `m.nor`, `m.col` (0 to 1), `m.uv` and `m.idx` as plain arrays, and `m.vertices`, `m.triangles`:

| Call | Does |
| --- | --- |
| `m.add(other, t)` | Copy another mesh in, moved (parts and anchors too) |
| `m.transform(t)` | Move, turn or scale it where it is |
| `m.paint(c or fn(x, y, z, nx, ny, nz, old))` | Recolour corners: by height, by slope, by noise |
| `m.flat()`, `m.smooth()` | Faceted (low-poly) or smooth normals |
| `m.bounds()`, `m.stand()` | `{ min, max, size }`; centre it and stand it on y = 0 |
| `m.part(name, mesh, pivot)`, `m.anchor(name, point)` | A moving part (`m.parts`), a named point (`m.anchors`) |
| `m.vert(x, y, z, nx, ny, nz, u, v, c)`, `m.tri(a, b, c)`, `m.quad(a, b, c, d)`, `m.clone()` | Building by hand (counter-clockwise from outside) |

## props.js: low-poly props

Every prop is a mesh that stands on y = 0 and faces +z. It takes `{ seed, colours: { … } }` plus the options listed. Sizes are about right, not exact.

| Call | Options; colours | Parts / anchors |
| --- | --- | --- |
| `L.props.tree(o)` | height 4; trunk, leaf | |
| `L.props.pine(o)` | height 6, tiers 4; trunk, leaf | |
| `L.props.palm(o)` | height 6, fronds 7; trunk, leaf, nut | |
| `L.props.deadTree(o)` | height 4; bark | |
| `L.props.bush(o)` | size 1, berries; leaf, berry | |
| `L.props.rock(o)` | size 1, rough; stone | |
| `L.props.cactus(o)` | height 2.5, arms 2; skin | |
| `L.props.grass(o)` | size 0.4, blades 9; blade | |
| `L.props.flower(o)` | height 0.4, petals 6; stem, petal, centre | |
| `L.props.mushroom(o)` | height 0.5, spots; cap, stalk, spots | |
| `L.props.cloud(o)` | size 4; cloud, shade | |
| `L.props.mountain(o)` | size 30, height 16, snow 0.7; grass, rock, snow | |
| `L.props.crate(o)` | size 1; wood, edge | |
| `L.props.barrel(o)` | height 1.1; wood, hoop | |
| `L.props.fence(o)` | length 4, height 1, spacing 1.4 (along x); wood | |
| `L.props.wall(o)` | length 4, height 2, thick 0.5, battlements; stone | |
| `L.props.house(o)` | width 4, depth 5, storeys 1, roof gable/hip/flat, chimney; wall, roof, trim, glass, door | anchor door |
| `L.props.tower(o)` | radius 2, height 8, roof cone/battlements; wall, roof, glass | |
| `L.props.lamp(o)` | height 4; post, glass | anchor light |
| `L.props.sign(o)` | width 1.2, height 1.8; post, board | anchor face |
| `L.props.bench(o)` | length 1.6; wood, metal | |
| `L.props.tent(o)` | size 2.4; cloth, door, pole | |
| `L.props.column(o)` | height 3, radius 0.3, flutes 12; stone | |
| `L.props.arch(o)` | width 3, height 3.5, opening 0.6, thick 0.8; stone | |
| `L.props.chest(o)` | size 1; wood, metal | part lid (negative x opens) |
| `L.props.car(o)` | length 4.2; body, glass, tyre, hub, light, tail | parts wheelFL, wheelFR, wheelRL, wheelRR (spin x); anchor seat |
| `L.props.boat(o)` | length 5, mast; hull, deck, cabin, glass, sail, stripe | |
| `L.props.rocket(o)` | height 4, fins 3; body, nose, fin, window, nozzle | anchor flame |
| `L.props.figure(o)` | height 1.75; skin, hair, shirt, trousers, shoes | parts head, armL, armR, legL, legR (swing x) |
| `L.props.critter(o)` | size 0.8, ears up/down, tail; coat, belly, nose, eye | parts head, legFL, legFR, legRL, legRR, tail |
| `L.props.spots(o)` | Places `[{ at, turn, scale }]`: `{ count, area: [w, d] or radius, gap, scale: [lo, hi], seed, keep: (x, z) => bool }` | |
| `L.props.scatter(make(r, i), o)` | Many props as one mesh, at `spots(o)` | |
| `L.props.twoSided(m)`, `L.props.strip(path, width, side, colour)` | Thin things seen from both sides; a flat strip along a path (leaves, sails, ribbons) | |

## three.js: into three.js r149

| Call | Gives |
| --- | --- |
| `L.three.material(THREE, { kind, flat, … })` | One material that draws the corner colours. kind: lambert (default), standard, phong, basic, toon |
| `L.three.object(THREE, mesh, material, { linear, shadows })` | A Group. Parts sit in pivots: `group.userData.parts.wheelFL.rotation.x = …`; `group.userData.anchors` |
| `L.three.instanced(THREE, mesh, places, material, o)` | Many copies in one draw call, at `L.props.spots(…)` |
| `L.three.geometry(THREE, mesh, { linear })` | A BufferGeometry |
| `L.three.texture(THREE, tex, { repeat, smooth, linear, colour })` | A tiling DataTexture from a texture below |

Pass `linear: true` when the renderer's `outputEncoding` is `THREE.sRGBEncoding`.

## textures.js: tiling pictures painted in code

A texture is `{ w, h, data, height }`: RGBA bytes from the top row down, and how high each pixel stands. Every painter takes `{ size: 256 (or w, h), seed, colours: [dark, …, light] }` plus what is listed. Each one tiles without a seam. A 256 × 256 texture takes 10 to 60 ms, so paint them at load.

| Call | Picture; its own options |
| --- | --- |
| `L.tex.noise(o)` | Plain noise; scale, octaves |
| `L.tex.clouds(o)` | Clouds on sky; scale, cover, soft, alpha (clouds on clear) |
| `L.tex.starfield(o)` | Stars and nebula; density, nebula |
| `L.tex.wood(o)` | Grain across; rings |
| `L.tex.planks(o)` | Floor boards; boards, joints, gap, gapColour |
| `L.tex.bark(o)` | Bark, running up; scale |
| `L.tex.stone(o)` | Cobbles in mortar; cells, gap, mortar |
| `L.tex.brick(o)` | Running bond; rows, cols, gap, mortar |
| `L.tex.tiles(o)` | Square tiles; count, gap, chequer, grout |
| `L.tex.marble(o)` | Veined marble; scale, veins, vein |
| `L.tex.rock(o)` | Crags and cracks; scale |
| `L.tex.metal(o)` | Brushed metal; plates, rivets, scratches |
| `L.tex.rust(o)` | Rusty metal; amount, rust: [dark, light] |
| `L.tex.paper(o)` | Paper; fibres, blotches |
| `L.tex.fabric(o)` | Woven cloth; threads, weft |
| `L.tex.scales(o)` | Fish or dragon scales; rows, cols, edge |
| `L.tex.grass(o)` | Grass from above; flowers, flowerColours |
| `L.tex.sand(o)` | Sand with ripples; ripples |
| `L.tex.dirt(o)` | Earth with pebbles; pebbles, pebble |
| `L.tex.snow(o)` | Snow and glints; sparkle |
| `L.tex.water(o)` | Water with light playing on it; cells, light |
| `L.tex.lava(o)` | Crust and glowing cracks; cells, glow, hot: [colours] |
| `L.tex.hex(o)` | Hexagons; count, gap, edge |
| `L.tex.normalMap(tex, { strength })` | A normal map from a texture's height |
| `L.tex.recolour(tex, colours)`, `L.tex.tint(tex, colour, amount)` | Same texture, other colours |
| `L.tex.make(w, h, fn(u, v, out, x, y))`, `L.tex.PAINTERS` | Paint your own (`out = [r, g, b, a, height]`); the painters' names |

## canvas.js: 2D drawing (needs a page)

| Call | Does |
| --- | --- |
| `L.canvas(w, h)` | `{ canvas, ctx }` |
| `L.sprite(w, h, fn(ctx, w, h))` | A canvas drawn once |
| `L.toCanvas(tex)`, `L.pattern(ctx, tex or canvas, { scale })` | A texture as a canvas; as a repeating fill |
| `L.sheet({ name: canvas }, { padding, width })` | Packs sprites: `{ canvas, frames, draw(ctx, name, x, y, { scale, turn, alpha, flip }) }` |
| `L.path.roundRect(ctx, x, y, w, h, r)` | Each `L.path` call makes a path to fill, stroke or clip. They draw into a `Path2D` too |
| `L.path.polygon(ctx, x, y, sides, r, turn)`, `L.path.star(ctx, x, y, points, outer, inner, turn)` | |
| `L.path.gear(ctx, x, y, teeth, r, depth, hole, turn)` | Fill with `'evenodd'` for the hole |
| `L.path.blob(ctx, x, y, r, { points, wobble, seed })`, `L.path.cloud(ctx, x, y, w, { seed, puffs })` | |
| `L.path.heart(ctx, x, y, w)`, `L.path.arrow(ctx, x1, y1, x2, y2, width, head)` | |
| `L.path.burst(ctx, x, y, rays, inner, outer, turn)`, `L.path.ring(ctx, x, y, outer, inner)`, `L.path.wave(ctx, x, y, w, amp, waves, phase)` | |
| `L.draw.gradient(ctx, x0, y0, x1, y1, colours)`, `L.draw.radial(ctx, x, y, r, colours, r0)` | Fills from a list of colours (a palette's ramp) |
| `L.draw.glow(ctx, colour, blur, fn)` | Everything `fn` draws, glowing |
| `L.draw.raised(ctx, path2d, colour, { depth, light, dark })` | A tile, button or gem lit from the top left |
| `L.draw.text(ctx, text, x, y, { font, size, weight, fill, stroke, line, max, align, baseline, shadow })` | Text that shrinks to `max` width; returns the size used |

## particles.js: seeded 2D particles

`const fx = L.particles({ seed, max })`. Then `fx.burst(preset, x, y, changes)`, `fx.spout(preset, { x, y, w, h, rate })` (returns `{ move, stop }`), and each frame `fx.step(dt)` and `fx.draw(ctx)`. Also `fx.clear()`, `fx.count` and `fx.list()`. `changes` takes any preset field, plus `colour` and `area: [w, h]`. The fields are count, life, speed, angle, spread, gravity, drag, size, grow, spin, wobble, alpha, shape (dot, soft, spark, square, star, ring, leaf), blend and colours. The presets are in `L.particles.PRESETS`, and the shapes in `L.particles.SHAPES`.

| Preset | Look |
| --- | --- |
| `sparks` | hot streaks in every direction, falling |
| `embers` | glowing specks drifting up |
| `smoke` | soft grey puffs rising and spreading |
| `dust` | a soft puff kicked up from the ground |
| `confetti` | paper squares that flutter down |
| `debris` | chips and bits thrown out, falling hard |
| `splash` | water drops thrown up |
| `bubbles` | rings that wobble upwards |
| `stars` | twinkling stars bursting out |
| `glow` | a soft flash |
| `rain` | streaks falling (use with spout) |
| `snow` | flakes drifting down (use with spout) |
| `leaves` | leaves tumbling down |

## fonts/: lettering

`const family = await L.font(id)`, then `ctx.font = \`48px "${family}"\`` or `font-family` in CSS. All are SIL Open Font License, cut to the characters the games use (`dev/art/font.py`). The list is `FONTS` in `core.js`, and `dev/art/library-fonts.cjs` packs them.

| Id | Family, weights | For |
| --- | --- | --- |
| `inter` | Inter 400, 700 | clean sans for menus, labels and body text |
| `barlow-condensed` | Barlow Condensed 500, 700 | narrow sans for scores, timers and HUDs |
| `bebas-neue` | Bebas Neue 400 | tall capitals for titles and big numbers |
| `lora` | Lora 400, 700 | book serif for stories, letters and rules |
| `jetbrains-mono` | JetBrains Mono 400, 700 | monospace for code, terminals and tables of numbers |
| `patrick-hand` | Patrick Hand 400 | handwriting for notes, chalk and doodles |
| `metamorphous` | Metamorphous 400 | fantasy capitals for spells, quests and old maps |
| `press-start-2p` | Press Start 2P 400 | blocky pixel letters for arcade and retro |
| `cinzel` | Cinzel 400, 700 | carved Roman capitals for temples, crowns and awards |
| `pacifico` | Pacifico 400 | round script for diners, beaches and signs |
| `fredoka` | Fredoka 500, 700 | soft rounded sans for friendly and young games |
