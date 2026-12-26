# WorkGames

A collection of simple browser games behind a streaming-service style menu: a featured billboard, horizontally scrolling rows, hover previews, a details pop-up, "My List", "Continue Playing" and search.

**Runs 100% offline from the downloaded files.** There's nothing to install: no Node, no Python, no web server, no extensions, no internet. It's plain HTML, CSS and JavaScript, so it works on locked-down PCs.

## Run it

1. Get the files: `git clone` the repo, or on GitHub use **Code → Download ZIP** and extract it.
2. Open `index.html` in Edge or Chrome. Any of these works:
   - In VS Code, right-click `index.html` → **Reveal in File Explorer**, then double-click it.
   - In the VS Code terminal (**Terminal → New Terminal**), run `start index.html` (Windows) or `open index.html` (macOS).
   - Drag `index.html` into a browser window.

After editing a file, refresh the browser (F5) to see the change.

> If your PC has the **Live Preview** or **Live Server** VS Code extension, that works too, but you don't need it.

## Project layout

```
index.html                 entry page; loads the scripts below in order
assets/                    favicon and shared images
src/
  dom.js                   h() element helper, icons, shared WorkGames namespace
  store.js                 My List, Continue Playing, per-game saved data (localStorage)
  catalog.js               reads games/registry.js, validates it, builds the rows
  router.js                #/ (menu) and #/play/<id> (game)
  components/              nav, hero billboard, rows/tiles, hover preview, details modal
  skins.js                 menu styles: registry, the "Style" picker, helpers they share
  views/home.js            the Classic menu style (the default)
  skins/                   the other menu styles: Launcher, The Stacks, Dyno Cells, Cover Sheet
  views/player.js          full-screen game host + WorkGames.registerGame()
  styles/app.css           styling for the app and the Classic menu
  styles/skin-<id>.css     one stylesheet per menu style, scoped under its own class
games/
  registry.js              THE GAME LIST: titles, descriptions, genres, rows
  _template/game.js        a small working game to copy
  _shared/kit.js           the toolkit every game uses (see below)
  _shared/library/         the asset library: palettes, textures, 3D props, 2D shapes, particles, fonts (see below)
  _shared/ink.js …         the comic-book look of the two racers (see below)
  _shared/coming-soon.js   placeholder screen for games not built yet
  <id>/game.js             one folder per game
  <id>/cover.svg           16:9 cover art (or cover.webp, named in the registry)
```

## Adding a game

1. Copy `games/_template` to `games/my-game`.
2. In `games/my-game/game.js`, change `'_template'` to `'my-game'`.
3. Add an entry to `games/registry.js`:
   ```js
   {
     id: 'my-game',            // must match the folder name
     title: 'My Game',
     description: 'One or two sentences.',
     genre: 'arcade',          // arcade | puzzle | board | word (see `WorkGames.genres`)
     tags: ['Quick'],
     players: '1 Player',
     playtime: '2 min',
     controls: 'Arrow keys',
   },
   ```
   This registry entry is plain data: the menu reads it to show your game. Optional flags are `isNew`, `featured` (the big billboard), `trending` (the Trending Now row) and `rank: 1–5` (the Top 5 row).
4. Draw it with the asset library (see below): its palettes, textures, props, particles and fonts take your game's colours, so you don't start from nothing.
5. Add `games/my-game/cover.svg` (or `.png`/`.jpg`/`.webp`, set via `cover: 'games/my-game/cover.png'`). Use 16:9 art with the subject in the centre, because the Top 5 row crops it to portrait. Scripts that generate rendered covers live in `dev/covers/`.
6. Refresh the page. If something is wrong with the entry, the browser console (F12) says what.

The sample games already in the menu are placeholders. To build one, replace its `game.js` (e.g. `games/snake/game.js`) with a real implementation based on the template.

### Game contract

```js
WorkGames.registerGame('my-game', {
  mount(root, ctx) {
    // root: empty element that fills the screen. Render your game into it.
    // ctx.game: the registry entry. ctx.exit(): back to the menu.
    // ctx.signal: aborted when the game closes, so listeners added with { signal } clean themselves up.
    // ctx.storage.get(key, fallback) / .set(key, value): saved per game (high scores etc.)
    window.addEventListener('keydown', onKey, { signal: ctx.signal });
    const frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame); // optional cleanup when the game closes
  },
});
```

`registerGame` hands the framework your game object. The framework calls `mount` each time the player presses Play, and calls the function `mount` returns when they leave the game. Hooking listeners to `ctx.signal` and returning a cleanup means nothing keeps running in the background after they go back to the menu.

### Shared game kit

`WorkGames.kit` (`games/_shared/kit.js`) gives every game the same look and controls. Use it rather than writing your own:

| Helper | What it does |
| --- | --- |
| `kit.overlay(root)` | Start, pause and game-over panel with buttons, stats and option pickers (mode, difficulty). An option with `onChange` acts as soon as it is picked |
| `kit.hud(root, items)` | Score / time readouts in the top-right corner |
| `kit.viewport(root, signal, { width, height })` | Canvas with a fixed-size world scaled to fit any screen. `fit: 'height'` shows a wider slice on wide screens (for scrolling games); `insetBottom` leaves room for a control bar, and `view.setMargin(units)` for a drawn frame |
| `kit.looks(root, { signal, storage }, opts)` | Two ways to draw one game, a new look and Classic, with a Look option for the menus (see "Games with two looks") |
| `kit.images({ name: 'games/my-game/x.webp' })` | Load pictures (`await` it in `mount`) |
| `kit.loop(signal, step)` | Animation loop that calls `step(dt)` every frame and stops when the game closes |
| `kit.keyboard(signal, onKey)` / `kit.swipe(el, signal, fn)` | Keyboard and touch input |
| `kit.screen(root, ...children)` | Centred layout for board/card games built from HTML |
| `kit.css('games/my-game/style.css')` | Load a stylesheet for your game (`await` it in `mount`) |
| `kit.script('games/_shared/vendor/x.js')` | Load a plain-script library once (`await` it in `mount`) |
| `kit.best(storage, key, value)` | Save best scores / times |

`games/_template/game.js` uses most of these.

The rules exist because the page runs straight from disk:

- **Plain scripts only, no `import`/`export`.** Browsers refuse to load ES modules from `file://`.
- **No network.** Don't use CDN scripts, web fonts or remote images. Put assets in the game's folder and reference them as `games/my-game/sprite.png`.
- **No `fetch()` of local files.** It is blocked on `file://`. Put data in JS instead, e.g. `const LEVELS = [...]`.
- Keep game state inside `mount()`. The script loads once, but `mount` runs on every play.

## The asset library

`games/_shared/library/` holds the building blocks that game art is made from, shared by every game so that nobody draws a tree, a brick wall or a burst of sparks twice. Nothing in it has a style of its own: a game passes its own colours, sizes and counts, and keeps its own look. Double-click `dev/viewer/library.html` to see all of it drawn, with the line of code that makes each piece.

| File | What it has |
| --- | --- |
| `INDEX.md` | Every call in the library, one line each. Start here. |
| `core.js` | Seeded dice, noise that tiles, colour maths, and `L.load` / `L.font` to load the rest |
| `palettes.js` | 16 palettes with the same roles (background, ink, accent, a ramp of six…), so a game can wear any of them |
| `shapes.js` | 3D meshes without an engine: boxes, cylinders, lathes, extrusions, tubes, lofts, rocks, terrain |
| `props.js` | 30 low-poly props: trees, rocks, buildings, a car, a boat, a person, an animal, and more. Some have moving parts |
| `three.js` | Puts shapes and props into three.js: one material, parts in pivots, thousands of copies in one draw call |
| `textures.js` | 23 textures painted in code (wood, brick, stone, metal, water, lava, stars…) that tile without a seam, and normal maps |
| `canvas.js` | 2D paths (stars, gears, hearts, clouds…), gradients from a palette, text that fits, sprite sheets |
| `particles.js` | Seeded sparks, smoke, dust, confetti, rain, snow and more for a 2D canvas |
| `fonts/` | 11 fonts packed into stylesheets: sans, condensed, display, serif, monospace, handwriting, fantasy, pixel, Roman, script, rounded |

```js
await kit.script('games/_shared/library/core.js');
const L = WorkGames.library;
await L.load('props', 'three');                       // loads what they need, once
const tree = L.props.pine({ seed: 3, colours: { leaf: '#2f5e3a' } });
scene.add(L.three.object(THREE, tree, L.three.material(THREE)));
```

Everything except `canvas.js` also runs in Node, so rules and tests can use it. Anything random takes a seed, so the same seed gives the same picture everywhere.

When a game needs a building block that another game could use, add it to the library instead of the game, add its line to `INDEX.md`, and run `node dev/tests/t-library.cjs`. That test checks the library and fails if `INDEX.md` and the code disagree. Never change what an existing call gives for the same arguments, because games already rely on it: add an option or a new name instead. The fonts are listed in `FONTS` in `core.js` and packed by `node dev/art/library-fonts.cjs`.

## The comic-book look

Apex Circuit and Fast Lane share these files in `games/_shared/`. Any three.js game can use them; the comment at the top of each one shows how.

| File | What it does |
| --- | --- |
| `ink.js`, `ink.css` | The cartoon materials, ink outlines, sky, motion blur and speed lines, plus matching menu and HUD styles. `LOOKS` holds the drawing styles (Storybook, Summer Cel, Badlands Ink, Woodblock Frost, Ink & Neon, Manga Splash). `SCENES` holds the colours of each place and says which style it uses. |
| `cockpit.js`, `cockpit.css` | The car interiors, drawn as SVG. `hand: 'left'` or `'right'` says which side the wheel is on. |
| `toon-scenery.js` | Trees, rocks and other props, and the helpers that merge them into a few big meshes. |
| `toon-cars.js`, `toon-cars-data.js` | The cars. The two player cars are modelled by `dev/models/toon-cars.py`, which writes the data file. Set `CHUNK` to 0 in `toon-cars.js` for normally proportioned traffic; for the player cars, change the numbers in `SPEC` and run the script again. |

`node dev/covers/racers.cjs` photographs both games' menu covers.

## Games with two looks

The simple games can each be drawn in two ways: a new look, and Classic, which is how the game looked before. (Chess is new; its Classic is a flat board for slow PCs.) The Look option in the game's menus switches between them, at any time, and the choice is remembered per game. The rules, saves and best scores are the same in both, except in Paddle Ball: there Centre Court is tennis, and Classic is the table-top game it grew out of.

| Game | New look | Drawn by |
| --- | --- | --- |
| Snake | Jade Temple: a jade serpent on a torchlit temple floor | `jade.js`, with pictures rendered in Blender by `dev/art/snake.py` |
| Paddle Ball | Centre Court: a 1970s tennis poster, and real tennis | `court.js`, all drawn on the canvas |
| Word Guess | Departures: a split-flap board in a railway station | `station.js`, with the hall behind it rendered by `dev/art/word-guess.py` |
| Brick Breaker | Cathedral: a stained-glass window lit from behind, which lets the daylight in as you break it | `cathedral.js`, with the wall rendered by `dev/art/brick-breaker.py` |
| Number Merge | Geode: every number is a mineral in a cave, from plain quartz up to diamond, and they grow bigger and rarer | `geode.css` and `geode.js`, with the crystals rendered by `dev/art/number-merge.py` |
| Mine Field | Sounding: a sonar chart of deep water with a sweeping beam, rusty sea mines, and buoys for flags | `sonar.css` and `sonar.js`, with the mine, buoy and water rendered by `dev/art/mine-field.py` |
| Memory Match | Night Garden: a deck of moths, owls and night flowers stamped in gold foil, among fireflies | `night.css` and `night.js`, with the deck drawn and the garden rendered by `dev/art/memory-match.py` |
| Sliding Puzzle | Clockwork: brass plates cut from one engraved dial, over a train of gears that turns in the gap | `clockwork.css` and `clockwork.js`, with the dial and gears made by `dev/art/sliding-puzzle.py` |
| Sudoku | Ink: digits brushed on handmade paper in front of an ink landscape. A finished box is circled in one stroke, and a solved page gets a red seal with your time | `ink.css` and `ink.js`, painted by `dev/art/sudoku.py` |
| Four in a Row | Night Market: lit paper lanterns that slide down the cords of a lacquered rack, in front of a street of stalls, with fireworks for a win | `market.css` and `market.js`, with the rack, lanterns and street rendered by `dev/art/four-in-a-row.py` |
| Tic-Tac-Toe | Stitchwork: felt patches in an embroidery hoop, crosses sewn in wool, noughts that are buttons, and a gold seam through the winning three | `stitchwork.css` and `stitchwork.js`, with the hoop, marks and sewing table rendered by `dev/art/tic-tac-toe.py` |
| Word Scramble | Soup of the Day: seven pasta letters bobbing in a bowl of tomato soup on a diner counter. The word goes on a plate, and what you find is written on the order pad | `soup.css` and `soup.js`, with the pasta, bowl and counter rendered by `dev/art/word-scramble.py` |
| Space Rocks | Tin Toys: a wind-up rocket among printed tin rocks, which burst into cogs and springs | `tin.css` and `tin.js`, with the toys rendered and the board printed by `dev/art/space-rocks.py` |
| Pip Roll | Pop-Up Book: a paper pop-up book, with a page of its own for every level and scenery that folds up as you roll | `storybook.css` and `storybook.js`, with the pop-ups cut by `dev/art/pip-roll.py` |
| Daily Grind | Chalkboard: a framed blackboard with the shop as a chalk menu, where your coffee empire is drawn round the cup as you buy it | `chalkboard.css` and `chalkboard.js`, with the doodles in `doodles.js`; the slate, frame and tray come from `dev/art/daily-grind.py` |
| Chess | Frost & Ember: an army of carved ice against one of cracked basalt, in 3D, on a board where a frozen sea meets a lava field. Classic is a flat board | `frost.css` and `frost.js`, with the pieces modelled and the board rendered by `dev/art/chess.py` |

In each game's folder, `game.js` has the rules, controls and menus and draws nothing. `classic.js` draws the old look and the file above the new one. Both read the game through the object `G` and hear about events through `on(name, data)`. `kit.looks` puts `data-theme="snake-new"` or `"snake-classic"` on the page, so each look's stylesheet can restyle the menus, score and top bar as well.

The pictures and most covers are rendered by the scripts in `dev/art/`, which need Blender's Python module; the top of `studio.py` says how to run them. The other covers are drawn in a browser by the scripts in `dev/covers/`.

## The painted look

Brinkhold and Swarmbreak share one world and one set of painted pictures. `node dev/art/brink.cjs` paints them ahead of time (the painters are in `dev/art/brink/`) and packs them into plain scripts, so the games only place, tint and light them.

| File | What it does |
| --- | --- |
| `games/_shared/brink-atlas.js`, `games/<id>/atlas.js` | The pictures. Generated: don't edit them by hand. |
| `games/_shared/brink.js` | Unpacks the pictures and draws them, smoke, flames and blasts included. |
| `games/<id>/look.js` | How each game puts them together: rock, chasm, rooms, guns, bugs. |
| `games/brinkhold/canyon.js` | Brinkhold's background: the moon, the far holds and their war. |

How bright the pictures are is one number, `LIFT` in `dev/art/brink/sprites.js` (lower is brighter). After changing it, run the baker with no arguments so both games stay matched.

`node dev/covers/brinkhold.cjs` and `node dev/covers/swarmbreak.cjs` photograph the menu covers.

## The horse kit

`games/_shared/horse/` holds a 3D horse that can be ridden, jumped, grown from a foal and bred. Hock and Hoof uses it. Double-click `dev/viewer/horse.html` to see all of it.

| File | What it does |
| --- | --- |
| `mesh.js` | The shapes. Generated by `node dev/art/horse.cjs`: don't edit it by hand. |
| `rig.js` | Joints, hair, reins, growing up. |
| `moves.js` | Gaits, turning, jumping, refusing, grazing. It works out where every hoof goes. |
| `coats.js` | Coat colours and how foals inherit them. |
| `face.js`, `paint.js` | The rider's face, and the Golden ink look. `PARTS` in `paint.js` lists what it can draw, including sand, white boards, dashes on the ground and lettering (`paint.signs(canvas)`). |
| `land.js` | The country round about: hills, trees, grass and the shapes to build fences from. Optional. |

Load `vendor/three.min.js` first, then the files in the order above. The least a game needs:

```js
const renderer = new THREE.WebGLRenderer({ canvas });
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, canvas.width / canvas.height, 0.1, 400);
const paint = HorsePaint(THREE, renderer);
const rig = HorseRig(THREE, { age: 4, rider: true, tack: 'saddle' });
const horse = HorseMoves.create({ bones: rig.frame.bones });
paint.dress(rig, HorseCoats.look(HorseCoats.STOCK.bay, 6));
paint.size(canvas.width, canvas.height);
scene.add(rig.group);
horse.ask.speed = 5.8; // m/s

function frame(dt, time) {
  horse.step(dt);
  rig.pose(horse.pose());
  rig.flow(dt, [-horse.speed, 0, 0]); // the wind on its hair
  rig.finish();
  const { x, y, z, heading } = horse.at;
  rig.group.position.set(x, y, z);
  rig.group.rotation.y = heading;
  camera.position.set(x, 1.5, z + 8);
  camera.lookAt(x, 1.2, z);
  paint.render(scene, camera, { time, focus: [x, 1.2, z] });
}
```

This makes a ridden bay horse and canters it past an empty sky. Call `frame` from the game's loop. To jump a fence, call `horse.jump({ height: 1.1, distance: 24 })`; the horse adjusts its own strides to meet it.

## The rally car

`games/rally/` is a car, eight kinds of ground, three roads and five kinds of weather. The driving doesn't depend on the picture: `surfaces.js`, `car.js`, `contact.js`, `stage.js` and `driver.js` have no page code.

Press N while driving for the next weather: clear, evening, rain, night or fog. Only rain changes how the car drives, so times in the rain are kept apart.

There are three pictures, under Settings:

| Picture | What it is |
| --- | --- |
| Full | Real light, shadows, weather, trees and dust. It needs a graphics chip. |
| Lighter | The same with fewer pixels, smaller shadows, fewer plants and no beams of light. The game goes here by itself when Full is too slow. |
| Plain | Boxes, cones and flat colours. The game starts with this on a PC without a graphics chip. |

| To change | Edit |
| --- | --- |
| What a surface feels like (grip, how far the car slides before it lets go, drag, bumps) | `SURFACES` in `surfaces.js`. Each number is explained at the top. |
| The car (weight, power, gears, springs, dampers, differentials) | `SPEC` in `car.js` |
| The brake settings on the B key | `BRAKES` in `car.js`. Real is what the tyres can hold; the others add grip while you brake. |
| The grip settings on the H key | `GRIPS` in `car.js`. Real is what the surface has; the others add grip in corners only. |
| How the keys turn into steering and pedals, and how much help there is | `HANDS` in `driver.js` |
| A road | `STAGES` in `stage.js` |
| A kind of bumps (washboard, potholes, ruts) | `ROUGH` in `stage.js`. A road uses one with `go(70, { rough: 'potholes' })`. |
| A kind of weather | `WEATHER` in `stage.js` (its name, and whether the ground gets wet), `LOOKS` in `real/looks.js` (sun, sky, air, film) and `AIR` in `draw.js` (the plain picture) |
| What rain does to a surface | `IN_RAIN` in `surfaces.js`, which names the wet surface for each dry one |
| The car's paint | `PAINTS` in `real/livery.js` |
| The plain picture, the land and the cameras | `draw.js` |
| The real picture | `real/real.js`, whose top lists the steps. `real/wood.js` has the trees and grass, `real/spray.js` the tracks and dust, `real/shaders.js` the shaders. |

Press T while driving to open the workshop, which changes the main numbers live. **Copy settings** puts them on the clipboard, so they can be made permanent in the files above.

The rough road shows how well the car keeps its wheels down. The workshop draws the load on each tyre as you drive, with red marks where it's in the air, and the finish has a table of every section and tyre with the change since your last run.

### Record a drive

To show somebody what the car does wrong, record it. Choose **Drive and record** on the start screen, or press V while driving. Press X each time the car does something wrong, and V again to stop. The game asks what was wrong and saves one zip, up to about 25 MB for the two minutes that fit.

The zip has 20 pictures a second (one second to a sheet, with the keys, the slide and the front wheels drawn under each), a line of numbers for every frame, and everything needed to drive it again. To read one:

```
node dev/tests/rally-tape.cjs rally-2026-12-26-140002.zip                        # what happened, and the seconds before each X
node dev/tests/rally-tape.cjs rally-2026-12-26-140002.zip what-if steering=full  # the same keys with another setting
```

## Third-party code

`games/_shared/vendor/three.min.js` is [three.js](https://threejs.org) r149 (MIT licence, see `three.LICENSE.txt`), used by the 3D games. It is the last release with a plain-script build, so it loads from `file://`. It's only loaded when a 3D game starts.

The lettering in `games/_shared/ink.css` is [Kanit](https://fonts.google.com/specimen/Kanit) (SIL Open Font License, see `KANIT-LICENSE.txt`), embedded in the file so nothing is downloaded.

The lettering in Boomtown (`games/ace-high/font.css`) is [Saira](https://fonts.google.com/specimen/Saira+Extra+Condensed), in its Extra Condensed and Semi Condensed widths (SIL Open Font License, see `SAIRA-LICENSE.txt` beside it), embedded the same way.

The lettering in Hock and Hoof (`games/hock-and-hoof/font.css`) is [Caprasimo](https://fonts.google.com/specimen/Caprasimo) and [Alegreya Sans](https://fonts.google.com/specimen/Alegreya+Sans) (SIL Open Font License, see `FONTS-LICENSE.txt` beside it), embedded the same way.

The asset library's fonts (`games/_shared/library/fonts/`) are embedded the same way, each with its licence beside it (all SIL Open Font License): [Inter](https://fonts.google.com/specimen/Inter), [Barlow Condensed](https://fonts.google.com/specimen/Barlow+Condensed), [Bebas Neue](https://fonts.google.com/specimen/Bebas+Neue), [Lora](https://fonts.google.com/specimen/Lora), [JetBrains Mono](https://fonts.google.com/specimen/JetBrains+Mono), [Patrick Hand](https://fonts.google.com/specimen/Patrick+Hand), [Metamorphous](https://fonts.google.com/specimen/Metamorphous), [Press Start 2P](https://fonts.google.com/specimen/Press+Start+2P), [Cinzel](https://fonts.google.com/specimen/Cinzel), [Pacifico](https://fonts.google.com/specimen/Pacifico) and [Fredoka](https://fonts.google.com/specimen/Fredoka).

The new looks of the simple games embed their lettering the same way (all SIL Open Font License, with the licence beside the stylesheet): [Caesar Dressing](https://fonts.google.com/specimen/Caesar+Dressing) and [Cinzel](https://fonts.google.com/specimen/Cinzel) in Snake, [Shrikhand](https://fonts.google.com/specimen/Shrikhand) in Paddle Ball, [Barlow Condensed](https://fonts.google.com/specimen/Barlow+Condensed) in Word Guess, [Pirata One](https://fonts.google.com/specimen/Pirata+One) in Brick Breaker, [Metamorphous](https://fonts.google.com/specimen/Metamorphous) in Number Merge, [B612 Mono](https://fonts.google.com/specimen/B612+Mono) in Mine Field, [Limelight](https://fonts.google.com/specimen/Limelight) in Memory Match, [IM Fell English SC](https://fonts.google.com/specimen/IM+Fell+English+SC) in Sliding Puzzle, [Ma Shan Zheng](https://fonts.google.com/specimen/Ma+Shan+Zheng) in Sudoku, [Bungee](https://fonts.google.com/specimen/Bungee) in Four in a Row, [Baloo 2](https://fonts.google.com/specimen/Baloo+2) in Tic-Tac-Toe, [Lobster](https://fonts.google.com/specimen/Lobster) and [Patrick Hand](https://fonts.google.com/specimen/Patrick+Hand) in Word Scramble, [Bowlby One](https://fonts.google.com/specimen/Bowlby+One) in Space Rocks, [Grandstander](https://fonts.google.com/specimen/Grandstander) and [Delius Swash Caps](https://fonts.google.com/specimen/Delius+Swash+Caps) in Pip Roll, [Fredericka the Great](https://fonts.google.com/specimen/Fredericka+the+Great) and [Patrick Hand](https://fonts.google.com/specimen/Patrick+Hand) in Daily Grind, [Metamorphous](https://fonts.google.com/specimen/Metamorphous) and [Almendra](https://fonts.google.com/specimen/Almendra) in Chess. `dev/art/font.py` packs a font into a stylesheet.

## Saved data

My List, Continue Playing, when each game was last played, the chosen menu style and anything games store with `ctx.storage` live in the browser's localStorage. That data stays on that PC and browser only. If localStorage is blocked, everything still works, it just isn't remembered.
