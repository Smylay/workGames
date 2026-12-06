# Roadmap

Ideas raised so far, so they don't get lost between sessions. Tick items off in the PR that does them.

## Atom Works

Done:

- [x] Hex table, pistons, tracks, twin, tri and hex arms, tri-bonder, unbonder, duplicator, disposal
- [x] Seeded Random Lab: an 80×60 table, the same seed gives the same puzzle on any machine
- [x] Repeat (Y) and wait (W / V) instructions
- [x] Longer tooltips for every instruction, and a hover hint line under the palette
- [x] The palette is grouped (Rotate, Grab / drop, Pivot, Extend, Track, Flow), and each group opens on click
- [x] The palette shows only the instructions that work with the selected arm
- [x] Placing and dragging show a ghost of the whole part, which the wheel or Q turns before it goes down
- [x] Sulfur, the metal ladder (iron → copper → silver → gold) and sparks, plus Charger, Fuser and Neutralizer glyphs
- [x] 25 puzzles
- [x] Random Lab inputs sit 4–6 steps from the target, not 20+ columns away
- [x] Reset (X) walks the arm back one move per cycle (shown faded), the way Opus Magnum does it, not an instant snap home
- [x] Solution slots: up to 12 designs per puzzle (new, copy, rename, delete), each with its last solve
- [x] GIF export: replay a design and download it as an animated GIF. Copy gives a still PNG, since browsers can't put an animated GIF on the clipboard

To do:

- [ ] **Score histograms.** After a solve, show where your cycles, cost and area sit. Since everything is offline, this would compare against your own past solves and a few built-in reference scores, not other players.
- [ ] **True conditional instructions.** W and V cover waiting; branching on what is under the gripper ("if atom, skip next") is not built.
- [ ] **Lab daily seed.** One seed per date, so everyone in the office gets the same puzzle that day.
- [ ] **Random Lab chemistry.** The generator still only builds H / O / C / N molecules. Let it use sulfur, metals and sparks, as a setting.
- [ ] **Track ghost.** Placing track still previews one cell, and track can't be moved as a whole.
- [ ] The "metal" label on the Charger sits close to the atom on small screens.

## Contrail

Done:

- [x] Three theatres, each with three contracts picked from a board of three, then a boss (Leviathan, Bastion, Wraith)
- [x] Six contract types (air superiority, intercept, strike, escort, anti-shipping, bounty) with threat levels and modifiers
- [x] Hangar between sorties: repairs, wingmen, special weapons, parts, airframe swaps. Reputation unlocks five airframes
- [x] Manual flight: W/S pitch, no auto-levelling; a throttle that holds (Shift up, B down and airbrake) with an afterburner zone; right click changes target; enemy missiles a well-timed break can beat
- [x] Mouse roll (captured pointer, sensitivity setting), Q/E keyboard roll, A/D rudder; hard turns bleed speed; enemy missiles turn at half rate within 1 km of a player pulling hard

To do:

- [ ] **Human balance pass.** Damage, AI skill and pay were tuned with a test autopilot that never dodges, not with people.
- [ ] Mouse-aim flight (steer towards the pointer) as an alternative scheme. The mouse only rolls for now; mouse-aim would need its own assisted roll.
- [ ] Endless mode after the third boss: a fourth "act" that keeps scaling.

## Swarmbreak

Done:

- [x] Fixed-path horde tower defence: waves of 40–300 small mobs with armoured heavies among them, green goo where they die
- [x] Eight mob types (Mite, Skitterling, Drone, Glider, Shellback, Broodmother, Brute, Hive Titan boss) and six towers with three levels and two specialisations each
- [x] Campaign (eight maps, stars, unlocks), Endless (best wave per map) and Swarm Run (20 waves, card drafts, gene samples and a Lab of perks)

To do:

- [ ] **Human balance pass.** Waves and maps were tuned with a debug autopilot. It wins every map; Spiral and Three Mouths are probably easier than their place in the order suggests.
- [ ] Sound: gunfire, flamers and the swarm.
- [ ] A fast-forward speed above 3× for late Endless waves.

## Throughput

Done:

- [x] Traffic logistics incremental on seeded towns (small, medium, large; river or not; shareable town codes)
- [x] Twelve goods across raw sites, factories, markets and a rail yard; routes with vans, haulers, express vans and freighters; site upgrades
- [x] Town traffic with a morning and evening rush; signs, traffic lights with a full phase editor, roundabouts, turn lanes, widened roads and bought bypasses and bridges
- [x] Regional goals that open districts, then endless growth goals

To do:

- [ ] **Human balance pass.** Prices, truck costs and goals were tuned with a scripted run through the first goal only. Goals 2 onwards and the late-game cash curve haven't been played.
- [ ] Performance check on a large town with a big fleet on a slow office PC.

## Brinkhold

Done:

- [x] Chasm-fortress RTS against an AI hold across a bottomless gap (Easy, Normal, Hard; seeded walls shared by both sides)
- [x] Dig into the cliff, build 17 kinds of room: power, water, food, crew bunks, mines, grapple arms that fish ore and salvage from the void, foundry, shell and missile works
- [x] Armour plates, flak that shoots shells down, repair drones; autocannons, howitzers, missile racks and an ion lance, all needing crew, power and ammo
- [x] Blueprints that dig themselves in, auto-targeting with per-gun or all-gun targets, a ceasefire to build up, pause and 1–3× speed, autosave
- [x] Phone layout with a folding bottom sheet
- [x] v2 depth: a bigger hold, walking crew who haul every item, dig, build, mend, drink, eat and sleep; floors and ladders; rock ceilings that need Support Beams within two cells or crack and cave in; Reinforcement that rusts and needs mending; guns that wreck rock, beams and ladders; research tiers from Research Labs; goods passing through shared walls; stockpile limits; AI that digs galleries, props them and bridges shot-out floors

To do:

- [ ] **v2 AI pacing (known weak).** AI-vs-AI runs: first guns at about 20–35 min (target 12–15), research tier 2 at about 20–27 min and tier 3 at 40–60, matches end at 50–80 min or not at all. Gun count stays low (1–6) because face slots run out (one per gallery end) and the economy is alloy-starved early. Some losing holds still starve while food or water sits out of reach.
- [ ] **v2 UI gaps.** No room inventory or worker panel, no structure overlay toggle, no research tier screen (only an Orders line), blueprint placement hints are noisy for inside rooms, floaters pile up at high speed.
- [ ] **Human balance pass.** Nobody has played a full v2 match by hand; balance comes from AI-vs-AI runs only.

Next round (agreed after the first v2 playtest; all on the PR #43 branch):

1. **Beams behind rooms.** A cell can hold a room and a beam behind it. With no room there, the whole beam shows; with a room on top, a small bracket marker shows. Rooms can then stack without beams either side. Ladders still need their own column. Draw ladders as metal, not wood. Sim: `fix` no longer blocks rooms for beams. `checkPlace` and `checkFix` allow a beam under or over a room. `pillarAt` counts a beam behind a room. Placing a room no longer removes the beam.
2. **Paused dig shows.** Rebuild `F.marks` on every frame, or whenever a mark changes, not only when game time moves.
3. **Buried core.** The core starts near the top corner on the chasm side, under rock that depends on difficulty: Easy 5 cells, Normal 3, Hard 2. The enemy has to blast through to reach it. Things to update to match:
   - the starting hall and shaft
   - the arrival spot
   - `exposedRoom` and targeting
   - the AI's core plating, which becomes reinforcement on the cover rock
4. **Wreckage from the valley.** Real pieces rise on updrafts and drift across the chasm. Grapples catch common pieces within reach on their own. Rare pieces (crystal, big alloy) drift further out, and you click one to send a hook before it drifts away. Draw the pieces and a hook that travels to them. The AI clicks rare pieces too, with a reaction delay set by difficulty.
5. **AI pacing.**
   - Field guns by about 12–15 min.
   - Give more cliff-face slots: put 1×1 face rooms in both rows of a hall's end, and fall back to a crew spot within reach.
   - Fix losing sides starving while food is out of reach: posts and needs should check that crew can actually reach the room.
   - Targets: tier 2 by about 20 min, tier 3 by about 35, matches ending at 45–70 min.
6. **Missing UI.**
   - A room panel with its stock, workers and status.
   - A research screen with tier progress and what each tier unlocks.
   - A structure overlay toggle that shows spans, weak cells and unsafe digs.
   - Cleaner placement hints: only reachable spots near open floor.
   - Floaters merged at high speed.
7. **Performance.** Profile a 60-minute match with many rooms and crew: the per-frame structure pass over every cell, crew drawing, and the walk-field cache. Hold 60 fps on a slow PC.
8. Rerun `run-all --changed`, look at the screenshots, and update this list.
- [ ] Sound: guns, impacts, digging.
- [ ] Performance check on a slow office PC late in a long match (many rooms, shots and particles).

## New games

- [x] Lemmings-style: Trundlers
- [x] Endless temple runner: Ruin Runner
- [x] Rolling-ball physics platformer: Pip Roll
- [x] Arcade jet-combat roguelite: Contrail
- [x] Horde tower defence on fixed paths: Swarmbreak
- [x] Logistics: Throughput (traffic and supply chains in a growing town)
- [x] Base-building RTS: Brinkhold (rival fortresses on the two walls of a chasm; v2 adds crew, structure and research)
- [ ] Tower defence: maze-building on an open field, where your towers make the path
- [ ] Deckbuilder roguelike in the style of Slay the Spire: a branching map, card rewards and relics
- [ ] Peggle-style: aim, bounce through pegs, clear the orange ones

## Housekeeping

- [x] **Regression tests in the repo.** `dev/tests/` holds the Playwright tests and the 25 Atom Works reference solutions. They need Node for development only; see its README.
- [ ] Human playtesting of the newer games for difficulty. So far the checks are only automated: solvable, no crashes, and screenshots.
- [x] Test the 3D games (Apex Circuit, Ruin Runner, Contrail) on a real GPU. They run fine on the owner's laptop.
- [ ] Check that Random Lab seeds give the same puzzle in Firefox and Safari, not just Chromium.
