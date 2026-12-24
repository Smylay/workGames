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
4. Add `games/my-game/cover.svg` (or `.png`/`.jpg`/`.webp`, set via `cover: 'games/my-game/cover.png'`). Use 16:9 art with the subject in the centre, because the Top 5 row crops it to portrait. Scripts that generate rendered covers live in `dev/covers/`.
5. Refresh the page. If something is wrong with the entry, the browser console (F12) says what.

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
| `kit.overlay(root)` | Start, pause and game-over panel with buttons, stats and option pickers (mode, difficulty) |
| `kit.hud(root, items)` | Score / time readouts in the top-right corner |
| `kit.viewport(root, signal, { width, height })` | Canvas with a fixed-size world scaled to fit any screen. `fit: 'height'` shows a wider slice on wide screens (for scrolling games); `insetBottom` leaves room for a control bar |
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

## The comic-book look

Apex Circuit and Fast Lane share these files in `games/_shared/`. Any three.js game can use them; the comment at the top of each one shows how.

| File | What it does |
| --- | --- |
| `ink.js`, `ink.css` | The cartoon materials, ink outlines, sky, motion blur and speed lines, plus matching menu and HUD styles. `LOOKS` holds the drawing styles (Storybook, Summer Cel, Badlands Ink, Woodblock Frost, Ink & Neon, Manga Splash). `SCENES` holds the colours of each place and says which style it uses. |
| `cockpit.js`, `cockpit.css` | The car interiors, drawn as SVG. `hand: 'left'` or `'right'` says which side the wheel is on. |
| `toon-scenery.js` | Trees, rocks and other props, and the helpers that merge them into a few big meshes. |
| `toon-cars.js`, `toon-cars-data.js` | The cars. The two player cars are modelled by `dev/models/toon-cars.py`, which writes the data file. Set `CHUNK` to 0 in `toon-cars.js` for normally proportioned traffic; for the player cars, change the numbers in `SPEC` and run the script again. |

`node dev/covers/racers.cjs` photographs both games' menu covers.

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

`games/_shared/horse/` holds a 3D horse that can be ridden, jumped, grown from a foal and bred. No game uses it yet. Double-click `dev/viewer/horse.html` to see all of it.

| File | What it does |
| --- | --- |
| `mesh.js` | The shapes. Generated by `node dev/art/horse.cjs`: don't edit it by hand. |
| `rig.js` | Joints, hair, reins, growing up. |
| `moves.js` | Gaits, turning, jumping, refusing, grazing. It works out where every hoof goes. |
| `coats.js` | Coat colours and how foals inherit them. |
| `paint.js`, `face.js` | The Golden ink look, and the rider's face. |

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

## Third-party code

`games/_shared/vendor/three.min.js` is [three.js](https://threejs.org) r149 (MIT licence, see `three.LICENSE.txt`), used by the 3D games. It is the last release with a plain-script build, so it loads from `file://`. It's only loaded when a 3D game starts.

The lettering in `games/_shared/ink.css` is [Kanit](https://fonts.google.com/specimen/Kanit) (SIL Open Font License, see `KANIT-LICENSE.txt`), embedded in the file so nothing is downloaded.

The lettering in Boomtown (`games/ace-high/font.css`) is [Saira](https://fonts.google.com/specimen/Saira+Extra+Condensed), in its Extra Condensed and Semi Condensed widths (SIL Open Font License, see `SAIRA-LICENSE.txt` beside it), embedded the same way.

## Saved data

My List, Continue Playing, when each game was last played, the chosen menu style and anything games store with `ctx.storage` live in the browser's localStorage. That data stays on that PC and browser only. If localStorage is blocked, everything still works, it just isn't remembered.
