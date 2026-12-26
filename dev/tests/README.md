# Regression tests

These are browser tests for development only. Playing the games never needs any of this, and nothing in `index.html` loads it.

Each test opens `index.html` straight from disk in headless Chromium, the same way players open it. It plays or pokes one game and fails on any of these:

- a console error;
- a page error;
- an outside network request;
- a thrown check.

## Run

You need Node 18+ and Playwright with its Chromium:

```
npm install --no-save playwright
npx playwright install chromium
node dev/tests/run-all.cjs --changed    # what this branch can affect (use this before a PR)
node dev/tests/run-all.cjs --changed --list   # just say which tests that is, and why
node dev/tests/run-all.cjs              # everything (about 20 minutes)
node dev/tests/run-all.cjs atom lab     # only files with "atom" or "lab" in the name
node dev/tests/t-atom-works-puzzles.cjs # one test
```

`--changed` compares the branch with `origin/main`, counting uncommitted and new files too:

- **A game's files** run that game's tests plus the menu smoke tests (`t-all-games`, `t-home`, `t-skins`, `t-template`).
- **A game with two looks** runs `t-looks` as well.
- **A test file** runs that test.
- **`games/registry.js` or a cover** runs the smoke tests.
- **A shared helper other than the kit** (such as `games/_shared/gif.js`) runs the tests of the games that load it.
- **The viewer pages in `dev/viewer/`** run the tests named after them.
- **Docs, the generators in `dev/art/`, `dev/covers/` and `dev/models/`, and the design pages in `dev/mockups/`** run nothing.
- **Anything shared by every game** runs the whole suite: `src/`, `index.html`, `kit.js`, `vendor/` or `harness.cjs`.

Games live in their own folders and only one is mounted at a time, so a change to one game can't break another.

`npm install` here only downloads Playwright into `node_modules/`, which git ignores. It changes nothing in the game.

Screenshots go to `dev/tests/shots/`, which git also ignores. A failing test saves `<name>-FAILED.png`. Look at the screenshots after a UI change: a test can pass and still look wrong.

## What's here

| File | Covers |
| --- | --- |
| `harness.cjs` | Shared `run(name, fn, options)` helper plus `sleep()` |
| `run-all.cjs` | Runs the `t-*.cjs` tests (all, by name, or `--changed`) and prints a pass/fail table |
| `atom-works-solutions.cjs` | A reference solution for each of the 25 puzzles in The Shipyards |
| `boomtown-bot.cjs` | Scripted players for Boomtown (random, careless, sensible, expert). Run it by itself to see how often each one wins; `t-ace-high-rules.cjs` uses it to check the balance |
| `t-ace-high*.cjs` | Boomtown (once called Ace High): the rules and balance in Node, a run played through the page, and the flight and every screen at five window sizes |
| `t-all-games.cjs`, `t-home.cjs`, `t-template.cjs` | The menu, and every game mounting and unmounting cleanly |
| `t-skins.cjs` | The menu styles: the Style picker, every game reachable and playable in each style, search, each style's own controls, phone width |
| `t-atom-works-*.cjs` | The Shipyards (once called Atom Works): every puzzle solved in the sim, the editor UI, repeat and wait, ghosts and the palette, solution slots, GIF export, hull shapes, the ship log, zooming and old saves |
| `t-looks.cjs` | Every game with two looks (`kit.looks`): the default, switching, remembering, nothing left behind on leaving, and the same seeded round played in both. `node dev/tests/t-looks.cjs snake` runs one game |
| `t-chess*.cjs` | Chess: the rules, the six levels and every puzzle in Node, then the page: a game with mouse and keyboard, clocks, the review, the puzzles, giving up on 3D, a phone |
| `t-contrail*.cjs` | Contrail: flight, combat and every contract won on the autopilot (`t-contrail`); every terrain, its water, roads and woods, and contracts over hard ground (`-terrain`); the town planner in Node on made-up land (`-city`); and the towns in the game: dry, solid, seen from afar, roads that stop at the gates, the harbour, and the mission generator (`-towns`) |
| `t-gif-encoder.cjs` | The shared GIF encoder: Chromium decodes back exactly the frames that went in |
| `t-hock-and-hoof-rules.cjs` | Hock and Hoof's rules in Node: the figures join up, tests differ, marks are fair, a better rider scores more, no horse goes through the fence, schooling can be felt. `node dev/tests/hock-rider.cjs [tests] [grade]` prints the marks by horse, help and skill |
| `t-hock-and-hoof-courses.cjs` | Hock and Hoof's show jumping in Node: every course fits in the ring and can be ridden, better riding and better horses get fewer faults, stops always lead on, nobody jumps a fence by turning past it. `node dev/tests/hock-jumper.cjs [courses] [level]` prints the faults by horse and skill |
| `t-hock-and-hoof-jumping.cjs` | Hock and Hoof's show jumping in the browser: a course jumped with the keys, poles that fall and are put back, the marks on the sand, the sheet and what is saved |
| `t-hock-and-hoof-design.cjs` | Courses the player lays out, in Node: what counts as ridable gets ridden, what does not says why, fences stay in the ring, and codes bring back the same course |
| `t-hock-and-hoof-board.cjs` | The drawing board in the browser: dragging and turning fences with the mouse and keys, riding the course, keeping it, codes, and a phone |
| `t-hock-and-hoof-music.cjs` | Riding to music in Node: every ride fits its tune and its horse, hooves land on the beat, all notes are in key, better hands score more, hammering on the keys does not pay. `node dev/tests/hock-dancer.cjs [rides] [level]` prints scores by horse and skill |
| `t-hock-and-hoof-dance.cjs` | Riding to music in the browser: with the keys, the band joining in and leaving, pausing, a job of the yard, a class at a show, and a phone both ways up |
| `t-hock-and-hoof-yard.cjs` | The yard's rules in Node: days, jobs, ageing, retiring, shows and prizes, and how fast a poor, fair and good player gets on. `node dev/tests/hock-yard.cjs [yards] [days]` prints it |
| `t-hock-and-hoof-trails.cjs` | The trails in Node: slopes, bends, jumps, the ford, the sea and everything to see are fair, everything in the notebook can be found somewhere, and the worst rider on the least willing horse still gets home. `node dev/tests/hock-hacker.cjs [trail] [rides]` prints the rides by horse and skill |
| `t-hock-and-hoof-riding-out.cjs` | Riding out in the browser: looking at things, the notebook, the brook, the sheet, the same as a job of the yard, the beach and the down, picking a trail, and a phone |
| `t-hock-and-hoof-grooming.cjs` | Grooming in Node: what each brush does, how a horse shows what it likes, and that a clean horse takes less time. `node dev/tests/hock-groomer.cjs [horses]` prints times and quality |
| `t-hock-and-hoof-brushes.cjs` | Grooming in the browser: with the mouse, as a job, as the turnout class of a show, and on a phone |
| `t-hock-and-hoof-trust.cjs` | Winning a foal's trust in Node: every foal warns before it goes, reading it well is quicker and better, and everybody gets there. `node dev/tests/hock-friend.cjs [goes]` prints how it goes by foal and skill |
| `t-hock-and-hoof-friends.cjs` | Winning a foal's trust in the browser: with the keys from the yard, following, practice, and a phone |
| `t-hock-and-hoof-family.cjs` | Breeding in Node: colours come out as often as the odds say, what foals inherit, growing up, stalls and the field, and that there is always a horse to ride |
| `t-hock-and-hoof-foals.cjs` | Breeding in the browser: a pair, the birth and the name, four years on, the coat book, a horse looking for a home, and a phone |
| `t-hock-and-hoof-stable.cjs` | The yard in the browser: a job from start to finish, the end of a day, a whole show with prizes, retiring a horse, saving, and a phone |
| `t-hock-and-hoof.cjs` | Hock and Hoof in the browser: a whole test ridden with the keys, the judge's sheet, saving, riding free, the cameras, pausing, and a phone both ways up |
| `t-library.cjs` | The asset library in Node: the same seed gives the same dice, noise, textures, props and particles; meshes are sound and face outward; props stand on the ground; textures tile without a seam; palettes are readable; every font has its stylesheet and licence; and `INDEX.md` lists everything there is and nothing that isn't. Then in the browser: `L.load` and `L.font` inside the app, and the gallery (`dev/viewer/library.html`) with a tile for everything, all drawn |
| `t-horse-moves.cjs` | The horse kit in Node: every gait at five ages (hooves reach the ground, stay put and stay out of it), changes of gait, turns, bumps, clearing fences, refusing, grazing, and coats inherited as often as the odds say |
| `t-horse-viewer.cjs` | The horse viewer in the browser: every movement, age, outfit, coat and view paints a horse, the family view and its odds, the keys, and four window widths |
| `t-rally-physics.cjs` | Rally's driving in Node: sprint, braking and cornering on every surface against ranges for a real car, locked wheels, flicks, the handbrake, every brake setting on every surface, how small a circle a held key makes with every grip setting, pulling away, landings, the ground, when a pace note turns red, and a scripted driver on all three roads, in the dry and in the rain, also one who only brakes when the note is red. `node dev/tests/rally-bench.cjs [surface]` prints the measurements, and `node dev/tests/rally-driver.cjs [loop or mixed] [surface] [skill] [steering help] [pedal help] [brakes] [grip] [weather]` prints a lap |
| `t-rally-contact.cjs` | Rally's tyres on bumps, in Node: one wheel over a plank and holes against the geometry of a round wheel, the recorder against a made-up car, washboard at three speeds, landings, and the scripted driver on the rough road. `node dev/tests/rally-contact.cjs [km/h] [surface or built]` prints every tyre in every section |
| `t-rally.cjs` | Rally in the browser: menus, keys, a simulated gamepad, every surface, the clock, a marked spot, the workshop, the finish, the rough road (is it drawn where the tyres find it?) with its table, and the sound level |
| `t-rally-weather.cjs` | Rally's weather and its real picture in the browser: all five kinds on all three roads, wet ground and lap times in the rain, the three pictures drive the same, five paints, a PC that is too old for the real picture, and a recording made in the rain. It draws without a graphics chip, so `roads`, `menu` or `old` after its name runs one part |
| `t-rally-tape.cjs` | Rally's recordings: a drive with keys, half presses, resets and changed settings is recorded in the browser, saved, and driven again in Node from the file alone, to within a millimetre. `node dev/tests/rally-tape.cjs <file>` reads a recording that somebody sends: how fast the PC drew it, every big slide, the seconds before each marked moment, and what the car would do with other settings |
| `t-last-light.cjs` | Last Light in the browser: the menu and settings, a run in each world, upgrades, winning, losing, the Climb, phone, no WebGL |
| `t-paddle-ball*.cjs` | Paddle Ball: the tennis rules, the serve and the balance of each level in Node, then both games (Classic and Centre Court) through their keys and menus |
| `t-last-light-sim.cjs` | Last Light's rules in Node: maps can be crossed, every weapon works, each world can be won, circling loses |
| `last-light-pilot.cjs` | The bot those runs use. On its own it plays any world a few times and prints how it went, for tuning |
| `t-random-lab*.cjs` | Random Orders in The Shipyards: validity across 1,566 settings and all three kinds of supplies (raw materials can always be refined into the target), old codes unchanged, the same puzzle in the browser and in Node, a raw-materials puzzle solved, inputs near the target, pan and zoom |
| other `t-*.cjs` | One or two per game, named after it |

The Shipyards and some other games expose test hooks (for example `window.__atomWorks`) only when the URL has `?debug`. Tests pass `{ query: '?debug' }` to use them.

After you change puzzles in The Shipyards, or its simulator, run `t-atom-works-puzzles.cjs`. It fails if any puzzle stops being solvable by its reference solution.
