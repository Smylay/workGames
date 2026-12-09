# Audio assets to source

Every file the games could use, with the name each must have. Drop a file in the folder shown, named exactly as listed (any of `.ogg`, `.mp3` or `.wav` as the extension). Nothing plays these yet: the code that loads them is a later step, so a missing file costs nothing, and you can source in any order.

Read [README.md](README.md) first for the file rules and where to find licensed sounds.

**Priorities.** P1 is what the game feels wrong without. P2 is polish. Do all the P1 rows of a pack and that pack is worth wiring up; the P2 rows can follow.

| Pack | Files | Priority 1 |
|---|---|---|
| Shared set | 16 | 7 |
| Brinkhold | 59 | 31 |
| Swarmbreak | 30 | 19 |
| **Total** | **105** | **57** |

Run `node dev/audio-check.cjs` from the repository root at any time. It lists what is still missing, which files break a rule (a loop that is an `.mp3`, a file over the size budget) and which files have no row in [CREDITS.md](CREDITS.md).

**Types.** `shot` plays once. `loop` repeats, so its end must join its start with no click, silence or change in volume.

**Pitch.** The game code will vary the pitch of shots by a few percent so repeats do not sound identical, so supply one file per row. Where a row asks for variants (the Swarmbreak splats), supply each one.

**Not on this list.** Apex Circuit and Contrail already make their own sound in code and need no files. No other game has audio planned. To add one, add a table here and a folder `assets/audio/<game-id>/`.

## Shared set

Any game can use these through the kit. They give every game basic feedback, so this is the best value for effort.

| Pri | File (no extension) | Length | Type | What it is |
|---|---|---|---|---|
| P1 | `shared/ui/click` | 0.05 s | shot | Soft button click or tick. Used constantly, so it must not tire the ear. |
| P1 | `shared/ui/back` | 0.1 s | shot | Same family as the click, lower in pitch. Back, cancel, close. |
| P1 | `shared/ui/error` | 0.2 s | shot | Short, soft "no" buzz. Not harsh: it plays when a move is refused. |
| P1 | `shared/ui/notify` | 0.4 s | shot | Gentle two-note chime for a toast or message. |
| P2 | `shared/ui/toggle-on` | 0.1 s | shot | Switch flipped on. |
| P2 | `shared/ui/toggle-off` | 0.1 s | shot | Switch flipped off. |
| P2 | `shared/ui/open` | 0.15 s | shot | A panel or menu opening: a soft whoosh. |
| P2 | `shared/ui/close` | 0.15 s | shot | The same panel closing. |
| P1 | `shared/sfx/win` | 2-3 s | shot | Short upbeat win jingle. Not tied to any genre, since every game can use it. |
| P1 | `shared/sfx/lose` | 2-3 s | shot | Short downbeat jingle. Sad, not comic. |
| P1 | `shared/sfx/new-best` | 2 s | shot | Sparkle or fanfare for a new best score. |
| P2 | `shared/sfx/coin` | 0.3 s | shot | Pickup or reward blip. |
| P2 | `shared/sfx/level-up` | 1.2 s | shot | Rising arpeggio. |
| P2 | `shared/sfx/countdown-tick` | 0.15 s | shot | One tick of a 3-2-1 countdown. |
| P2 | `shared/sfx/countdown-go` | 0.4 s | shot | The "go" at the end of the countdown. Higher than the tick. |
| P2 | `shared/music/menu-loop` | 90-120 s | loop | Calm, friendly bed for the home screen. No strong melody, no genre. |

## Brinkhold

Artillery duel across a chasm: dig, build, research, shoot. Most of the work is the guns and what they hit.

| Pri | File (no extension) | Length | Type | What it is |
|---|---|---|---|---|
| P1 | `brinkhold/ui/blueprint-place` | 0.3 s | shot | A blueprint laid: a soft stamp or thunk. |
| P2 | `brinkhold/ui/blueprint-cancel` | 0.2 s | shot | A blueprint cancelled or a room demolished. |
| P1 | `brinkhold/ui/dig-order` | 0.3 s | shot | A dig ordered: one pick strike or scrape. |
| P1 | `brinkhold/ui/aim-set` | 0.25 s | shot | Guns aimed at a target: a targeting-lock beep. |
| P1 | `brinkhold/ui/research-done` | 1.2 s | shot | Research finished: a bright tech chime. |
| P1 | `brinkhold/ui/alert` | 0.8 s | shot | Urgent two-tone warning ping. Core under attack, raiders in your hold. |
| P2 | `brinkhold/ui/speed-change` | 0.15 s | shot | Game speed changed: a small tick. |
| P1 | `brinkhold/sfx/gun-autocannon` | 0.25 s | shot | Single auto-cannon shot. It fires fast, so keep the tail very short. |
| P1 | `brinkhold/sfx/gun-twincannon` | 0.3 s | shot | Heavier than the autocannon: a double thump. |
| P1 | `brinkhold/sfx/gun-mortar` | 0.8 s | shot | Hollow tube launch, "thunk", with a faint rising whistle. |
| P1 | `brinkhold/sfx/gun-howitzer` | 1.5 s | shot | Huge boom with a rolling tail. The biggest gun sound. |
| P1 | `brinkhold/sfx/gun-missile` | 1.0 s | shot | Rocket ignition: a hiss and whoosh. |
| P1 | `brinkhold/sfx/gun-breaker` | 0.6 s | shot | Pneumatic hammer crack. A rock-breaking tool, not a cannon. |
| P1 | `brinkhold/sfx/gun-flak` | 0.3 s | shot | Sharp anti-air pop or crack. |
| P2 | `brinkhold/sfx/gun-heavyflak` | 0.5 s | shot | A bigger flak pop with a little thump. |
| P2 | `brinkhold/sfx/gun-pointdef` | 0.2 s | shot | Rapid zip. It fires in quick bursts. |
| P2 | `brinkhold/sfx/gun-sentry` | 0.15 s | shot | Small rifle chatter. |
| P2 | `brinkhold/sfx/gun-cluster` | 1.0 s | shot | A pop followed by a scatter of small launches. |
| P2 | `brinkhold/sfx/gun-buster` | 1.2 s | shot | Deep heavy thud with sub-bass. A bunker-busting round. |
| P2 | `brinkhold/sfx/gun-lance` | 1.0 s | shot | Rising ion zap. A sci-fi beam. |
| P2 | `brinkhold/sfx/gun-railgun` | 1.2 s | shot | Capacitor charge, then a snap and crack. |
| P2 | `brinkhold/sfx/gun-arc` | 0.7 s | shot | Electric crackle. |
| P2 | `brinkhold/sfx/gun-emp` | 1.0 s | shot | Low pulse "whump" with electronic fizz. |
| P2 | `brinkhold/sfx/gun-incendiary` | 0.9 s | shot | Like the mortar, but with a gas "fwump". |
| P1 | `brinkhold/sfx/hit-rock` | 0.5 s | shot | A shell hitting rock: a dull crunch with falling debris. |
| P1 | `brinkhold/sfx/hit-room` | 0.6 s | shot | A shell hitting a metal room: clang and crunch. |
| P1 | `brinkhold/sfx/explosion-small` | 0.8 s | shot | Small blast: a crate, a gun, a shell in the air. |
| P1 | `brinkhold/sfx/explosion-large` | 1.8 s | shot | A room or core destroyed: big boom with rubble. |
| P1 | `brinkhold/sfx/cave-in` | 2.5 s | shot | Rumble into an avalanche of falling rock. |
| P1 | `brinkhold/sfx/shield-hit` | 0.4 s | shot | Energy ping with a hum ripple. |
| P1 | `brinkhold/sfx/shield-break` | 1.0 s | shot | Glassy shatter with a power-down. |
| P2 | `brinkhold/sfx/rubble` | 0.8 s | shot | Loose rock settling. |
| P2 | `brinkhold/sfx/fire-burst` | 1.0 s | shot | Gas igniting: a whoomph. |
| P2 | `brinkhold/sfx/fire-loop` | 3 s | loop | Crackling fire, for a burning room. Must loop with no click. |
| P2 | `brinkhold/sfx/emp-hit` | 1.0 s | shot | Electronic power-down, rooms stopped by a pulse. |
| P1 | `brinkhold/sfx/dig-loop` | 2 s | loop | Pick or drill chipping through rock. Must loop with no click. |
| P1 | `brinkhold/sfx/build-loop` | 2 s | loop | Hammering and welding. Must loop with no click. |
| P2 | `brinkhold/sfx/room-complete` | 0.6 s | shot | A room finished: a solid thunk with a short rising tone. |
| P2 | `brinkhold/sfx/beam-placed` | 0.4 s | shot | A steel prop going in: a clank. |
| P2 | `brinkhold/sfx/grapple-loop` | 2 s | loop | Winch and cable whirr, for the grapple arm. |
| P2 | `brinkhold/sfx/drone-loop` | 2 s | loop | Small multi-rotor hum, for a repair drone. |
| P2 | `brinkhold/sfx/heal` | 0.5 s | shot | Soft medical blip. |
| P2 | `brinkhold/sfx/crew-hurt` | 0.3 s | shot | Short, generic grunt of pain. |
| P2 | `brinkhold/sfx/crew-death` | 0.6 s | shot | A crew member lost. Quiet, not gory. |
| P2 | `brinkhold/sfx/soldier-rifle` | 0.2 s | shot | Single rifle shot. |
| P2 | `brinkhold/sfx/soldier-drilled` | 0.5 s | shot | A soldier trained: a boot stomp or whistle. |
| P1 | `brinkhold/sfx/tremor-warn` | 3 s | shot | Rising low rumble with a warning tone: the Seismic Sensor speaking. |
| P1 | `brinkhold/sfx/quake-loop` | 4 s | loop | Heavy ground shaking. Must loop with no click. |
| P1 | `brinkhold/sfx/supply-ping` | 1.0 s | shot | A supply crate rising: a hopeful chime. |
| P1 | `brinkhold/sfx/blimp-loop` | 3 s | loop | Slow twin-propeller drone, for a blimp crossing the chasm. |
| P1 | `brinkhold/sfx/alarm-raid` | 2 s | loop | Klaxon siren: enemy raiders in your hold. |
| P2 | `brinkhold/sfx/wreck-storm-loop` | 4 s | loop | Wind and metal debris clatter. |
| P2 | `brinkhold/sfx/rope-drop` | 0.8 s | shot | Raiders roping down: a rope zip and a thud. |
| P1 | `brinkhold/ambience/chasm-wind-loop` | 30-60 s | loop | Wide, cavernous wind over a huge drop. The permanent bed under everything. |
| P2 | `brinkhold/ambience/hold-hum-loop` | 30 s | loop | Low underground machinery and power hum. |
| P1 | `brinkhold/music/build-loop` | 90-150 s | loop | Slow, tense industrial ambient with low percussion. Plays while you dig and build. |
| P1 | `brinkhold/music/war-loop` | 90-150 s | loop | Driving, percussive and urgent. Plays once the guns are firing. |
| P1 | `brinkhold/music/victory` | 8-12 s | shot | Win stinger. One-shot, not a loop. |
| P1 | `brinkhold/music/defeat` | 8-12 s | shot | Loss stinger. One-shot, not a loop. |

## Swarmbreak

Tower defence against hundreds of small creatures. The splats and the chaingun fire hundreds of times a minute, so they must stay pleasant on repeat.

| Pri | File (no extension) | Length | Type | What it is |
|---|---|---|---|---|
| P1 | `swarmbreak/ui/tower-build` | 0.4 s | shot | A tower placed: a mechanical thunk. |
| P1 | `swarmbreak/ui/tower-upgrade` | 0.6 s | shot | Rising ratchet or power-up. |
| P1 | `swarmbreak/ui/tower-sell` | 0.4 s | shot | Coins falling. |
| P1 | `swarmbreak/ui/wave-start` | 1.2 s | shot | Horn or alarm sting: a wave is coming. |
| P2 | `swarmbreak/ui/spec-pick` | 0.8 s | shot | A tower specialised: weightier than a plain upgrade. |
| P2 | `swarmbreak/ui/wave-clear` | 1.0 s | shot | Relief chime: the wave is dead. |
| P2 | `swarmbreak/ui/perk-buy` | 0.6 s | shot | Spending gene samples on a perk between runs. |
| P1 | `swarmbreak/sfx/gun-chaingun` | 0.12 s | shot | One chaingun round. It fires up to 15 times a second: no tail at all. |
| P1 | `swarmbreak/sfx/gun-flamer-loop` | 1.5 s | loop | Gas-jet roar. Must loop with no click. |
| P1 | `swarmbreak/sfx/gun-mortar` | 0.7 s | shot | Tube thunk. |
| P1 | `swarmbreak/sfx/mortar-impact` | 1.0 s | shot | Mid-size shell blast on the road. |
| P1 | `swarmbreak/sfx/gun-lancer` | 0.5 s | shot | Piercing, sharp rail or ion shot. |
| P1 | `swarmbreak/sfx/gun-arc` | 0.6 s | shot | Electric zap. |
| P2 | `swarmbreak/sfx/gun-cryo-loop` | 2 s | loop | Cold hissing vent. Must loop with no click. |
| P2 | `swarmbreak/sfx/freeze` | 0.4 s | shot | Frost crackle: a creature freezing. |
| P1 | `swarmbreak/sfx/mob-splat-1` | 0.25 s | shot | Wet splat of a small creature. Four variants: it plays constantly. |
| P1 | `swarmbreak/sfx/mob-splat-2` | 0.25 s | shot | Splat, variant 2. |
| P1 | `swarmbreak/sfx/mob-splat-3` | 0.25 s | shot | Splat, variant 3. |
| P1 | `swarmbreak/sfx/mob-splat-4` | 0.25 s | shot | Splat, variant 4. |
| P1 | `swarmbreak/sfx/mob-big-death` | 0.8 s | shot | An armoured Brute or Shellback dying: a heavy crunch and squelch. |
| P1 | `swarmbreak/sfx/titan-roar` | 2.0 s | shot | The Hive Titan arriving: a huge roar. |
| P1 | `swarmbreak/sfx/leak` | 0.6 s | shot | A creature reaches your base: an alarm thud. |
| P2 | `swarmbreak/sfx/shell-crack` | 0.3 s | shot | Armour chipping. |
| P2 | `swarmbreak/sfx/mob-screech` | 0.5 s | shot | Insect screech, used sparingly. |
| P2 | `swarmbreak/sfx/mother-spawn` | 0.8 s | shot | Broodmother giving birth: a wet pop and chitter. |
| P1 | `swarmbreak/ambience/swarm-loop` | 20-30 s | loop | Distant chittering and skittering of a mass of insects. Layered, no single distinct sound. |
| P1 | `swarmbreak/music/campaign-loop` | 90-150 s | loop | Tense, rhythmic, sci-fi military. |
| P2 | `swarmbreak/music/endless-loop` | 90-150 s | loop | Relentless and building, for Endless mode. |
| P2 | `swarmbreak/music/titan-loop` | 90-150 s | loop | Heavy boss-wave track. |
| P2 | `swarmbreak/music/run-loop` | 90-150 s | loop | Roguelite Swarm Run: a little more playful and desperate. |
