# WorkGames: notes for Claude

## Hard constraints

- The app must run by double-clicking `index.html` on a locked-down corporate PC. That rules out Node, a web server, network requests, ES modules, `fetch` of local files and CDN scripts. Use plain classic `<script>` files only, and keep any assets local.
- Every game is an original take on a genre, with its own name, art, levels and look. Never build a clone of a specific existing game.

## How the code is laid out

- `games/registry.js` is the game list, and `games/<id>/game.js` holds one game. The README covers the contract: `WorkGames.registerGame(id, { mount(root, { signal, storage, exit }) })`.
- `games/_shared/kit.js` is the shared kit: viewport fitting, loop, keyboard, swipe, overlay, hud, toast, best scores and helpers. Use it, not per-game copies. The keyboard helper ignores Ctrl / Alt / Meta combinations and typing in form fields.
- `games/_shared/gif.js` is an animated GIF encoder (no libraries). Load it on demand with `await kit.script('games/_shared/gif.js')`; The Shipyards uses it for replay export.
- `games/_shared/ink.js`, `cockpit.js`, `toon-scenery.js` and `toon-cars.js` are the shared comic-book look of Apex Circuit and Fast Lane. A change there affects both, so run and look at both. Each place has its own drawing style (`SCENES[..].look`); manga is only for custom roads.
- Attach listeners with `{ signal }` so they clean up when the game closes.
- The Shipyards was called Atom Works until its re-theme. Its id (`atom-works`), element codes (`H`, `Fe`…), part ids (`bonder`, `charger`…) and lab codes stay as they are, because players' saves use them. `games/atom-works/art.js` does its drawing: joined rooms share one hull, worked out from the bonds.
- Boomtown replaced Ace High and keeps its id (`ace-high`), so My List, best round and wins carry over. `games/ace-high/rules.js` has no page code and also runs in Node: after changing any number in it, run `node dev/tests/boomtown-bot.cjs` and compare the win rates with the ones in `ROADMAP.md`. In `world.js`, height in metres and movement on screen are separate on purpose, so the rocket never stalls or jumps.
- Brinkhold and Swarmbreak share one painted look. Their pictures are generated: change the painters in `dev/art/brink/`, then run `node dev/art/brink.cjs [shared|brinkhold|swarmbreak]`, which writes `games/_shared/brink-atlas.js` and each game's `atlas.js`. `games/_shared/brink.js` loads and places them, and each game's `look.js` does its drawing. A picture that is missing draws nothing and gives no error, so run `dev/tests/t-brink-look.cjs` after any change. Brinkhold's playable wall starts as bare rock: no houses on it.
- Brinkhold: a gun, arm or plate falls when a shot takes the last rock holding it (`held` and `dropLoose` in `sim.js`). After changing the rules of the war, some tests that replay a given seed need another one.
- Launch Lab: `game.js` is the rules and `art.js` the drawing, which only reads the game's state and is told about hits through `fx(name)`. `atlas.js` is generated: change `dev/art/launch-lab-paint.js`, then run `node dev/art/launch-lab.cjs`. After changing objects, spawn lists or boosts, compare `simulate()` earnings per level with the old version, because the shop prices are set from them.
- Blackseam: `levels.js`, `sim.js` and `ai.js` are the rules and have no page code, so they also run in Node; load `sim.js` before `ai.js`. `world.js` turns a level into faces and bakes its light, `models.js` builds the guns, monsters and props, `fx.js` the effects, and `render.js` draws. Two rules for levels, both tested: falling never kills and every pit has a way out, and no key, door or exit needs a jump. Give a level a new `rev` when you remake it, so its best times start afresh. After changing the rules or a level, run `dev/tests/t-blackseam-levels.cjs`.
- Throughput: `net.js`, `land.js`, `sim.js`, `parking.js` and `city.js` are the rules and have no page code, so they also run in Node. `land.js` makes the ground; an endless town adds pieces to it, and adding one must never change the land already there. Every car that comes or goes must come from or go to a drive, a bay or the map edge: `dev/tests/t-throughput-endless.cjs` checks this.
- Games that need debugging hooks expose them only when the URL has `?debug`, for example `window.__atomWorks`.

## Workflow

- One branch and one PR per game or feature, branched from `origin/main`. The owner merges.
- Tests live in `dev/tests/` (see its README). They use headless Chromium against `file://…/index.html`, the same way the user opens it, and fail on page errors or outside requests. Before a PR, run `node dev/tests/run-all.cjs --changed`. It runs the tests for the games the branch touched, plus the menu smoke tests. It runs the whole suite (about 20 minutes) only when shared code changed: `src/`, `index.html`, `kit.js`, the vendor libraries or the test harness. Add `--list` to see what it picked and why. Add or extend a test for what you change, and look at the screenshots of new UI.
- The Shipyards: every puzzle needs a reference solution in `dev/tests/atom-works-solutions.cjs`. `dev/tests/t-atom-works-puzzles.cjs` checks that the simulator solves all of them; run it after any engine change.
- `ROADMAP.md` is the running to-do list. Read it at the start of a session, and update it in the PR that finishes an item.
