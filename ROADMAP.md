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
- [x] Beams stand behind rooms (rooms stack with no beam gap; a bracket shows over the room), ladders keep their own column and are drawn as metal, marks laid while paused show at once
- [x] Buried core: starts under rock near the top corner on the chasm side (5 cells Easy, 3 Normal, 2 Hard). Shells must blast through the cover first; the AI reinforces its cover rock; hall, shaft and crew arrival follow it
- [x] Wreckage rising from the valley: pieces drift across the chasm, grapples catch common ones in reach on their own, rare ones (crystal pods, hull plates) are clicked to send a hook, the AI does the same after a reaction delay by difficulty
- [x] Room panel (crew at work, stock, beams behind with a confirmed pull-out), research screen (tier progress and unlocks, `R`), structure view (`G`: held and cracking ceilings, grounded beams), placement hints limited to spots the crew can walk to, merged "ready" and "+N" labels at speed
- [x] Review fixes after the depth PR (see the PR for detail): a cave-in can no longer crush the buried core (rooms above it still fall); the grapple cable stays drawn while its hook is on screen; a hooked piece is let go after 20 s if its arm is switched off or has no power, or 90 s if only its operator is away (breaks run up to about 40 s in AI play), and you are told when a piece you clicked is dropped; only clicked or rare hauls toast (auto-catches keep their floater); R and Esc close the research screen; the structure-view tip says beams stand on rock, a room or another beam; sharper tests (beams row, pull-out, core cave-in played through, sharpness controller); the `t-brinkhold` finish no longer fails when the war leaves us no working gun (it did in about 1 run in 3: the old finish failed 3 of 14 loaded runs and 2 of 5 alone): after 420 simulated seconds a shell is dropped on their core through the normal shot code, and the test prints which path finished the match
- [x] Frame rate: the sky and far walls are baked once the camera sits still, the vignette is a CSS overlay, and fog, lamps, rooms, crew, beams, ladders, cracks and particles outside the view are skipped. On top of that, adaptive sharpness drops the canvas resolution (down to 0.4×) when the median frame gap goes over about 24 ms (under about 42 fps). It judges the browser's own frame cadence, not draw-call timings (Chrome defers canvas rasterisation). A step down must prove it bought something. A 60 Hz display shows frame gaps in whole multiples of 16.7 ms, so one step can show no gain; the trial therefore also tries a step three levels down before giving up. If even that does not speed the frames up, the picture is put back, the browser's cap is remembered and the match stops stepping down, so a browser capped at 30 fps stays sharp (if the frames later get much worse than the cap, it looks again). It sharpens again after 20 s with headroom (under 18.5 ms, or as fast as a remembered cap allows); a sharper level that turns slow within 40 s is undone and retried after a hold (45 s, doubling to 15 min). Everything resets when a match starts. Known limit: a 50 Hz display never shows a gap under 18.5 ms, so after a heavy battle it stays soft until the next match (telling it apart from a PC that merely sits at 20 ms would make that PC test a sharper level every few minutes for nothing). Measured on a 60-minute state with the CPU throttled 4×: idle 13 → 20 fps at full resolution, and about 42 fps at the lowest step (was 35)

To do:

- [ ] **AI pacing, partly fixed.** AI-vs-AI on Normal, 6 seeds, 80 min: first guns now at 14–18 min (target 12–15), tier 2 at 10–22 min (target 20), tier 3 at 43–78 min (target 35) (tiers are gone: this is 600 and 2,000 RP of research, measured the same way), and only 2 of 6 matches ended (at 70 and 78 min); the rest stalemate with cores at 4,100–5,000 HP. Still missing: more cliff-face slots (1×1 face rooms need a ladder to be reachable), something that breaks a stalemate, and holds that starve when food sits in a part of the hold cut off by war damage. Easy AI builds no grapples by 30 min.
- [ ] **Human balance pass.** Nobody has played a full v2 match by hand; balance comes from AI-vs-AI runs only. The buried core's cover depth, wreckage supply and AI reaction delays are all unplayed.
- [ ] **Draw cost, what is left.** At 4× throttle a full-resolution frame is still about 50 ms idle and 68 ms while panning, so a very slow PC leans on the adaptive sharpness. The big remaining items are the baked-rock blit, per-frame room art (about 25% of the fortress pass) and the backdrop, which is redrawn every frame while the camera moves.
- [ ] **The 22-minute war is chaotic.** Whether our autopilot hold still has a working gun at the end of the war in `t-brinkhold` depends on real-time jitter earlier in the test (live frames get a different `dt`), so about 1 run in 3 ends with every gun shot away, uncrewed or stuck reloading. The test no longer depends on it (see the review-fixes entry above), but it also means the war is not a stable regression check on AI balance. **A second, worse flake in the same segment, found while checking the tech tree PR:** `t-brinkhold` sometimes fails `both holds should have grown their crew`, on `main` as well as on the tree branch, with a byte-identical failure each time: 2 of 30 runs on `main` (about 7%) and 6 of about 35 on the tree branch (about 17%). Same cause, so it is already on `main`; the branch fails about twice as often, plausibly because its extra research-screen steps before the hand-off change how often the hand-off lands on the bad step. It happens when the live part of the test hands our hold to the autopilot at exactly 153.533 simulated seconds (other hand-off times pass): our hold never builds a Mist Condenser, runs out of water, starves (crew 4, 16 dead, 0 guns at 24 minutes) while `F.ai.lastWant` stays `condenser`, although `checkPlan` finds 102 legal condenser cells and the AI's own `skip.condenser` has expired. Replaying the same hand-off from a save in Node, on the old sim and the tree sim, builds a condenser within five minutes every time (at 1/30 s, the game's step), so the live hold carries state that `serialise` does not (a stale reachability or slot cache after the test's rigged grapple arm, or similar). The same stuck want shows in AI-vs-AI (`bl12`-style runs: Normal seed 4 side 0 never plans a Barracks in ten minutes with `want=condenser`). A hold with no water that never builds a condenser is a real AI weakness, not just a test problem.
- [x] **Old saves.** `restore` accepts only the v3 save format, so a siege saved under v2 is still dropped, but the new-siege dialog now says so ("Your saved siege is from an older version and can't be continued"), and says "couldn't be read" for a v3 save that fails to restore. The old save stays in storage until a new siege saves over it. No attempt to convert v2 saves.
- [x] **Cover by difficulty.** Each hold now has its own depth: yours is buried 5 / 3 / 2 cells on Easy / Normal / Hard, theirs 2 / 3 / 5 (Normal is unchanged). Same wall for both, saves carry the depths and older saves keep the one shared depth they were made with. Not balanced by play. AI-vs-AI over 60 simulated minutes (3 seeds each) ended 0 / 1 / 2 matches on Easy / Normal / Hard, so long games are the existing AI-pacing problem, not something the deeper Hard enemy added.
- [x] **Bunker rooms.** 10 new rooms, 28 buildable in all, in sizes 3×2, 4×2, 2×3, 3×3 and 1×3 as well as the old 1×1 to 2×2: Barracks (4 bunks, 4×2), Hydroponics Hall (4×2, three fungus vats' food for two hands), Fog Column (1×3 on the cliff face, water), Geothermal Plant (3×2, deep, the power of three taps) and Deep Reactor (3×3, deep, tier 3), Vault (2×3, store 800), Smelter Hall (4×2, ore to alloy), Armoury (3×2, shells), Research Institute (3×2, research) and Bulkhead (1×3, cladding on the cliff face). Rooms are data (`ROOMS` in `sim.js`): the build menu now marks each room's tier (T2, T3) and dims the locked ones. Before this the catalogue topped out at 2×2 and nothing was hidden by research (every room was always listed; a locked one was only refused at placement). Crew allocation was changed so that a generator takes all the hands its room needs (before, every generator got one hand whatever its `crew`). The AI builds the Barracks, Geothermal Plant and Armoury; it does not build the tall rooms (its galleries are two rows high), so they are player-only for now. Crew can now dig one open cell overhead: without it a Vault, Reactor or Bulkhead planned on the hall floor never finished, because the cell above a two-high hall had nowhere to stand (`t-brinkhold-rooms` now builds each new room through the normal blueprint, dig, haul and build path, and fails without this). AI pacing on Normal, 6 seeds, 80 min, AI vs AI, before then after the rooms: first guns 14–19 min both, tier 2 at 10–11 min both, tier 3 within the usual spread, matches ended 2 of 6 then 1 of 6 (two more were left with a core under 2,000 HP), so the early game is unchanged and the AI uses the big rooms late (33–45 min in). Not balanced by play: the room numbers come from `t-brinkhold-rooms` (200 s of production per room) only.
- [x] **Soldiers.** A Barracks drills workers into soldiers up to a garrison the player sets (− n + on its panel; the AI keeps up to 6, one per 12 workers, once it has a Barracks). A recruit is a worker who drills for 30 s at the Barracks and is then issued 25 alloy and 4 shells from the stores. Soldiers are crew with a flag: they eat, sleep and take bunks like anyone, do no work (no post, digging, hauling or building), have 150 HP, and stand at the Barracks until raiders are in the hold, then chase and strike them (14 damage a second). Workers never fall under 4 or half the crew, so a hold cannot drill itself empty, and the skeleton-crew rule counts workers, so a hold whose workers were all drafted or killed still gets new hands. **Raiders** are the other side's units inside a hold (`spawnRaider`, also in `?debug` through `__brinkhold.B`): they walk the hold, go for the nearest crew (soldiers first when close) or the most valuable room, strike once a second for 12 (a hit on a room goes through the armour rule, so a Vault takes 7 and a core 4) and can end the match by destroying the core. Nothing in a real match sends raiders yet, so defending is tested with spawned ones; the blimp is what brings them. Saves stay at v3 (soldier flag, garrison and raiders are optional fields). Not balanced by play.
- [x] **Blimp raid.** A Barracks can send up to 4 idle soldiers over the chasm on a blimp ("Launch raid" on its panel; tier 2, ceasefire over, 60 alloy from the stores; the soldiers leave the crew, and the garrison quota redrafts replacements). The blimp (500 HP, 60 px/s, about a minute across) hangs over a column of the other clifftop chosen for the least rock to dig that opens onto the hold, ropes the raiders down, and leaves. **Flak** can shoot it (shells first; 45 a hit, 45% a shot; everyone aboard dies if it goes down before it has unloaded): over 8 seeds with flak at the AI's clifftop, first-gallery and second-gallery heights, 1 / 2 / 3 guns stopped the landing in 3 / 6 / 7 of 8 (but only 8 of 8, 14 of 16 and 18 of 24 of those guns were actually crewed, and the raiders there came down a ladder shaft that was already dug, so this measures flight and unloading exposure only, not digging). Landed raiders dig down at 10 damage a second each, only ever at rock (reinforcement soaks it, so reinforced cover is a real defence), leaving a rope (`F.rope`, a layer separate from ladders so nobody rebuilds it and it comes down all at once once the raid is over and nobody on it would be stranded). When the hole opens onto open air they rope down to the floor, onto a room's roof they drop through it (12 damage a row); from then they are ordinary raiders. Soldiers hear the digging and stand to under the hole (unless hungry, thirsty or tired). **AI:** raids once past the ceasefire at tier 2 with 2 or more soldiers to spare (keeps 2 at home), at most every 7 minutes, never against 2 or more flak, or against a hold with at least 2 more soldiers than it is sending; once raided it builds a Barracks if it has none, keeps up to 2 more soldiers, and keeps four shells per missing soldier in the stores (`shellFloor`, set only after a first raid) so that its guns cannot use up the kits before the Barracks is up. Without that floor a raided AI had no shells to issue and lost a core to two raiders in one AI-vs-AI seed; with it that seed drills three soldiers, clears the raiders and goes on. Measured over 6 seeds and both sides with alloy topped up to 400 (so it shows placement, not the AI's saving gate), 11 of 12 holds planned a Barracks within six minutes of being raided; the twelfth waited ten minutes behind a condenser it could not place, an AI snag that predates raids. The floor covers shells only: the kit's 25 alloy is not protected, and in a failed seed-1 attempt alloy was down to 3 when the soldiers were due. The AI does not build extra flak because of a raid (a rule for that showed no effect and was cut). AI-vs-AI on Normal over 80 minutes: raids no longer decide a match (1 of 6 ends, at 74 minutes, and it ends at 76 with AI raids switched off); all six raids in those runs were wiped out, and the one traced (seed 1's first) cost the raided hold about 13 crew before its soldiers cleared it. The test autopilot (`B.autopilot`, not reachable from the game) does the same with the player's soldiers. Saves stay v3 (`blimps`, `nextBlimp`, `rope`, raider `dig`/`col`/`mx` are optional). Not balanced by play. Known gaps: guns cannot hit a blimp (only flak); nothing can attack raiders digging until they break through; the landing column is picked by the pilot with full knowledge of the other hold; a hold raided before it has a Barracks takes about four minutes to get one up and loses about a dozen crew meanwhile (seed 1: 46 to 33); an old shaft stays open after a raid, so a later raid walks down it on a fresh rope and, over a room, leaves that roof without rock for shells to fall through.
- [x] **Tech tree.** Research tiers are gone. Research is a tree of 18 nodes in 8 branches (Engineering, Life, Power, Industry, Ordnance, Guided, Defence, Raiding): a node costs RP (some also burn crystal), can need several others (`needs`, across branches too: Siege Mortars needs Heavy Ordnance and Rock Bolting, Ionics needs Missile Guidance and Deep Reactors), and unlocks one room or blimp. A node is the only gate: `unlocked(F, type)` decides placement, the AI's pickers and the palette, nothing is derived from a tier, and a room with no node is there from the start (the foundry, shell works, autocannon, lab and the other basics). Labs work on one project: the player picks it on the research screen (`R`: a card per node, the rate and time left, banked progress on the nodes left part-way, a locked click says what it needs; the side panel's advice follows it), or the cheapest open node if none is picked. The AI follows a fixed order (`AI_TECH_FIRST`) and switches to Drill Yard once it has been raided. Saves carry `tech`, `tprog` and `project`; a save from before the tree gets the nodes its tier opened (`legacy` on each node) and no partial points. Rock Bolting (the old tier-2 reinforcement bonus) multiplies reinforcement already laid when it finishes. New sims: `t-brinkhold-tech` (tree shape, a gate per room type, lab picking and banking, crystal nodes, both save shapes, AI order) and `t-brinkhold-tech-ui` (palette lock and tooltip, tree states, switching, a refused click, the announcement); every other Brinkhold test grants what it needs with `B.grantTech`. AI-vs-AI pace, Normal, 6 seeds, 80 min, tree against the tiers: first guns at the same minute in all six (16, 15, 16, 14, 15, 19), the old tier-2 milestone (600 RP of research) at 11–12 min against 10–11, 1 of 6 matches ends (at 70 against 74 min); Hard 4 of 6 end at 45–60 min against 4 of 6 at 44–57 (different seeds); Easy: first guns and the 600 RP milestone unchanged, but one seed now reaches 2,000 RP at 51 min and the big rooms differ. The 2,000 RP milestone comes 9–12 min earlier on Normal in four of six seeds (for example 43 to 32 min and 53 to 41), probably because only the three crystal nodes burn crystal now where all tier-2 and tier-3 research did, so heavy and crystal content arrives sooner in AI play. In the pace tool `t2` and `t3` now mean 600 and 2000 total RP, the old tier thresholds. The Barracks now sits behind the Drill Yard node (third in the AI's order, done by about 6.5 min, before any raid can happen), so it is no longer there from the start; the raided-AI Barracks timing from the blimp item measured again on the tree gives the same result (11 of 12 holds plan one within six minutes of a raid at 25 min, the one exception the same stuck condenser). Every node is shown on the research screen; nodes two steps or more from an open one are drawn small (no blurb or bar) so that the screen stays short as the tree grows. Not balanced by play: the node costs (about 2,600 RP for the whole tree) come from the old tier totals and the AI-vs-AI runs only.
- [ ] **Content expansion, on top of the tree.** Each of these is its own PR with its own nodes: new weapons (twin autocannon, mortar, rail gun, cluster rack, bunker buster, arc projector, EMP pod, incendiary mortar), new defences (heavy flak, point defence, shield projector, decoy beacon, sentry gun, anti-dig mesh, reactive plate), new rooms (sickbay, water reclaimer, battery bank, crystal refinery, seismic sensor, drone bay, mess hall, assembly line, training yard, magazine), and random events plus AI doctrines (turtle, rusher, raider) that pick research paths. Each new item needs a node, art, a behaviour test that fails with the mechanic taken out, and an AI rule or a note that it is player-only.
- [ ] Sound: guns, impacts, digging.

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
