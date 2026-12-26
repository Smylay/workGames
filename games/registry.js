// The game catalogue. This file is the only place a game needs to be listed.
//
// To add a game:
//   1. Copy games/_template to games/<id> and change the id in its game.js
//      (WorkGames.registerGame('<id>', ...)).
//   2. Add games/<id>/cover.svg (16:9 art, keep the subject centred), or set `cover`
//      to another image path.
//   3. Add an entry below. Problems with an entry are reported in the browser console (F12).
//
// Fields:
//   id          url-safe id, must match the folder name (a-z, 0-9, -)
//   title       display name
//   description one or two sentences, shown in the hero / details modal
//   genre       one of the `genres` ids below; decides which row the game appears in
//   tags        short extra labels shown in previews and details
//   players     e.g. "1 Player", "1–2 Players"
//   playtime    typical session length, e.g. "2–5 min"
//   controls    how to play, shown in the details modal
//   isNew       shows a "New" badge
//   featured    the first featured game fills the big billboard at the top
//   trending    appears in the "Trending Now" row
//   rank        1–5, appears in the "Top 5" row in that position
//   cover       optional; defaults to games/<id>/cover.svg

window.WorkGames = window.WorkGames || {};

WorkGames.genres = [
  { id: 'arcade', label: 'Arcade', title: 'Arcade Classics' },
  { id: 'puzzle', label: 'Puzzle', title: 'Puzzles & Brain Teasers' },
  { id: 'board', label: 'Board', title: 'Board Games' },
  { id: 'word', label: 'Word', title: 'Word Games' },
];

WorkGames.games = [
  {
    id: 'chess',
    title: 'Chess',
    description:
      'An army of ice against an army of embers, on a board where the frozen sea meets the lava field. Play the computer at six levels, or a friend at the same PC, with or without a clock. Ask for a hint, look back over a finished game to see where it was lost, or solve more than a hundred checkmate puzzles. The flat Classic board is one click away.',
    genre: 'board',
    tags: ['Strategy', 'Versus', '3D'],
    players: '1–2 Players',
    playtime: '10–30 min',
    controls: 'Click a piece and then a square, or drag it. Arrow keys and Enter, U take back, H hint, F turn the board, Esc menu',
    isNew: true,
    cover: 'games/chess/cover.webp',
  },
  {
    id: 'hock-and-hoof',
    title: 'Hock and Hoof',
    description:
      'Run a small yard, one long summer evening after another. Three jobs a day: school a horse in the ring, jump a course, ride to a tune written for its stride, brush off the mud, make friends with a nervous foal, or ride out through the woods, over the down and along the beach. Every third day is a show, and rosettes open more stalls, trails and tack. Breed your own foals and collect their colours. Each horse answers in its own way: green Bracken drifts and dawdles, wise old Honey turns on a sixpence. Nobody fails and nothing goes wrong for long.',
    genre: 'arcade',
    tags: ['Horses', 'Riding', 'Breeding', '3D'],
    players: '1 Player',
    playtime: '1–3 min a ride, 5 min a day',
    controls: '↑ ↓ change gait, ← → steer, hold E for longer or Q for steadier strides, C camera, P pause (W A S D also work; touch controls on a phone)',
    isNew: true,
    cover: 'games/hock-and-hoof/cover.webp',
  },
  {
    id: 'copy-that',
    title: 'Copy That',
    description:
      'A crowd battle inside a computer. Launch little scripts, run them through the fork to copy them by the dozen, and send hundreds of them at hundreds of bugs. Ten sectors each hide a piece of real, famous malware with a trick of its own, from the Morris Worm to WannaCry. You will lose at first, but every bug you delete pays for upgrades that you keep.',
    genre: 'arcade',
    tags: ['Crowd battle', 'Roguelite', '3D'],
    players: '1 Player',
    playtime: '1–3 min a run',
    controls: 'Mouse, A / D or ← → to aim (touch: drag). C camera, M sound, Esc or P pause',
    cover: 'games/copy-that/cover.webp',
    isNew: true,
  },
  {
    id: 'blackseam',
    title: 'Blackseam',
    description:
      'The lift down into the Blackseam mine has gone silent. Fight through the Hollowed, miners the deep has emptied out, with a pick, a rivet pistol, a scattergun, a spinner, a charge thumper and a sunlamp. Jump, climb and blast your way up to ledges and galleries. Ring the shift bells, drain the basins, time the stamps and crack the vault: eight levels of keys, machines and hidden rooms, with a boss at the bottom.',
    genre: 'arcade',
    tags: ['Shooter', 'Retro', 'First-person'],
    players: '1 Player',
    playtime: '30–60 min',
    controls:
      'W A S D move, mouse to look around (click the view to capture it) or ← → and Page Up / Down, Space jump (hold to climb a ledge), click or F fire, E or right click open doors and work buttons, Shift walk, 1–6 or wheel switch weapon, Tab map, M sound, Esc pause',
    cover: 'games/blackseam/cover.webp',
    isNew: true,
    trending: true,
  },
  {
    id: 'fast-lane',
    title: 'Fast Lane',
    cover: 'games/fast-lane/cover.webp',
    description:
      'Weave through motorway traffic at ever-climbing speed. Skim past lorries for near-miss chains and shrug off a scrape, but hit anything square and the run is over. Brake too hard and the traffic behind runs into you. Five roads, from a quiet forest valley to a neon city at night, with forks that split around an island, plus a road maker for your own.',
    genre: 'arcade',
    tags: ['Racing', 'Endless', '3D'],
    players: '1 Player',
    playtime: '2–10 min',
    controls:
      '← → or A D steer, ↓ / S / Space brake, C camera, M sound, Esc pause. Touch: hold the left or right side to steer, both to brake',
    isNew: true,
    trending: true,
  },
  {
    id: 'brinkhold',
    title: 'Brinkhold',
    description:
      'Your hold clings to the lip of a bottomless chasm, and theirs glares back from the far wall. Dig down into the cliff, power and crew it, mine ore from the rock and fish scrap from the void, then hang guns on the cliff face and shell their Command Core into the dark.',
    cover: 'games/brinkhold/cover.webp',
    genre: 'arcade',
    tags: ['Strategy', 'Base building', 'Artillery'],
    players: '1 Player vs AI',
    playtime: '15–30 min',
    controls: 'Drag, WASD or arrows to pan, wheel to zoom, Tab to look across the chasm. Pick a room in the panel and click your hold to build. X to dig, T to aim a gun, Space pause, 1–3 speed, Esc cancel',
    isNew: true,
  },
  {
    id: 'throughput',
    title: 'Throughput',
    description:
      'Build the roads for a town that will not stop growing. Offices, schools and factories open where they like, homes fill in along your streets, and everyone drives. Lay streets, motorways, slip roads, bridges and tunnels, then tune junctions with signs, lights and roundabouts before the queues lock the town solid.',
    cover: 'games/throughput/cover.webp',
    genre: 'puzzle',
    tags: ['City building', 'Traffic', 'Strategy'],
    players: '1 Player',
    playtime: '25–45 min',
    controls: 'Pick a tool and drag to build. Click junctions and roads to change them. WASD, arrows or drag to move, wheel to zoom, right-drag or Q and E to turn. Page Up and Page Down raise or lower the road, H changes its shape, J snaps angles. F traffic view, U layers, N worst queue, Z undo, Space pause, 1–3 speed, Esc cancel',
    isNew: true,
  },
  {
    id: 'swarmbreak',
    title: 'Swarmbreak',
    description:
      'Hundreds of small creatures flood the roads towards your base, with armoured brutes in among them. Line the route with chainguns, flamers, mortars and lightning, and grind the swarm into goo. Campaign, Endless and a roguelite Swarm Run.',
    genre: 'arcade',
    tags: ['Tower defence', 'Horde', 'Roguelite'],
    players: '1 Player',
    playtime: '5–30 min',
    controls: 'Click a tower (or 1–6) then an open tile to build. Click a tower to upgrade (U), change targeting (T) or sell (Delete). Space sends the next wave, F speed, P or Esc pause',
    cover: 'games/swarmbreak/cover.webp',
    isNew: true,
  },
  {
    id: 'contrail',
    title: 'Contrail',
    description:
      'Sign with one of two arms makers and fly its jets on mercenary contracts across three theatres of islands, mountains, river canyons and sea cliffs: dogfight, stop bomber raids, sink convoys and bring down a flying fortress. Refit between sorties, save for the flagship, and remember you only get one life per run.',
    genre: 'arcade',
    tags: ['Flight combat', 'Roguelite', '3D'],
    players: '1 Player',
    playtime: '5–90 min',
    controls: 'Mouse to aim (click to capture): the jet rolls and turns to follow. W/S throttle (hold S at idle to airbrake), A/D rudder, Q/E and arrows fly by hand, Space missile, J or left click gun, right click or T target, R special, F flares',
    cover: 'games/contrail/cover.webp',
    isNew: true,
  },
  {
    id: 'ruin-runner',
    title: 'Ruin Runner',
    description:
      'Sprint along crumbling temple walkways high above the jungle with a boulder at your heels. Turn at junctions, jump gaps, slide under beams and grab the coins.',
    genre: 'arcade',
    tags: ['Endless runner', '3D'],
    players: '1 Player',
    playtime: '2–5 min',
    controls: 'Arrow keys or WASD (Space jumps), or swipe',
    isNew: true,
    trending: true,
  },
  {
    id: 'apex-circuit',
    title: 'Apex Circuit',
    cover: 'games/apex-circuit/cover.webp',
    description:
      'Strap in for a six-car race around a hilly 2.7 km circuit. Brake late, hit the apex and drift the hairpin, on a sunny island, among red rocks, in the snow or in a neon city at night.',
    genre: 'arcade',
    tags: ['Racing', '3D'],
    players: '1 Player',
    playtime: '3–8 min',
    controls: 'Arrow keys or WASD, Space handbrake, C camera, R reset',
    isNew: true,
    featured: true,
    trending: true,
  },
  {
    id: 'rally',
    title: 'In Progress Rally Game',
    cover: 'games/rally/cover.svg',
    description:
      'An early build that puts the driving first. One four-wheel-drive rally car, eight surfaces from tarmac to ice, and a different way to drive each of them. A test loop you can re-lay at a keypress, a 4 km stage with everything on it, a rough road that measures every tyre, and a workshop to change how it feels. Five kinds of weather, and rain takes grip away.',
    genre: 'arcade',
    tags: ['Racing', 'Driving', '3D', 'Early build'],
    players: '1 Player',
    playtime: '3–15 min',
    controls: 'Arrow keys or WASD, Space handbrake, 1–8 surface, N weather, C camera, R back on the road, T workshop, Esc pause. Or a gamepad',
    isNew: true,
  },
  {
    id: 'siege-line',
    title: 'Siege Line',
    description:
      'Train miners to dig gold, raise an army of brawlers, archers, guards and brutes, then march on the enemy castle before it marches on yours.',
    genre: 'arcade',
    tags: ['Strategy', 'Battle'],
    players: '1 Player',
    playtime: '8–20 min',
    controls: 'Mouse, 1–5 to train, R / D / A for orders',
    isNew: true,
    trending: true,
  },
  {
    id: 'last-light',
    title: 'Last Light',
    description:
      'One lamp and a map that never ends. Your weapons fire on their own: wake three landmarks, fuse your weapons and beat what comes, on a wild planet, in the caves below it and on a dead space station.',
    genre: 'arcade',
    tags: ['Survival', 'Roguelite'],
    players: '1 Player',
    playtime: '5–10 min',
    controls: 'WASD / arrow keys or hold the mouse, Space to dash',
    cover: 'games/last-light/cover.webp',
    isNew: true,
    trending: true,
  },
  {
    id: 'space-rocks',
    title: 'Space Rocks',
    description:
      'A lone ship in a field of drifting asteroids. Thrust, turn and blast big rocks into smaller ones before they smash into you. How long can you survive?',
    genre: 'arcade',
    tags: ['Shooter', 'Survival'],
    players: '1 Player',
    playtime: '3–10 min',
    controls: 'Arrow keys to fly, Space to fire',
    isNew: true,
    trending: true,
    cover: 'games/space-rocks/cover.webp',
  },
  {
    id: 'pip-roll',
    title: 'Pip Roll',
    description:
      'Roll Pip the ball through eight physics levels: climb on crates, stomp patrolling squares, ride moving platforms, bounce on springs and dodge spikes on the way to the flag.',
    genre: 'arcade',
    tags: ['Platformer', 'Physics'],
    players: '1 Player',
    playtime: '2–4 min a level',
    controls: 'Arrow keys or A/D to roll, Space / W / ↑ to jump, R to retry',
    isNew: true,
    trending: true,
    cover: 'games/pip-roll/cover.webp',
  },
  {
    id: 'snake',
    title: 'Snake',
    description:
      'Guide a hungry snake around the grid and eat everything in sight. Every bite makes you longer, so try not to run into your own tail.',
    genre: 'arcade',
    tags: ['Retro', 'Fast-paced'],
    players: '1 Player',
    playtime: '2–5 min',
    controls: 'Arrow keys or WASD',
    trending: true,
    rank: 1,
    cover: 'games/snake/cover.webp',
  },
  {
    id: 'daily-grind',
    title: 'Daily Grind',
    description:
      'Click the cup to brew, hire interns and baristas, open cafés and ship beans worldwide. Your coffee empire keeps brewing while you’re away.',
    genre: 'arcade',
    tags: ['Idle', 'Clicker'],
    players: '1 Player',
    playtime: 'Any time',
    controls: 'Mouse, Space to brew',
    isNew: true,
    trending: true,
    cover: 'games/daily-grind/cover.webp',
  },
  {
    id: 'number-merge',
    title: 'Number Merge',
    description:
      'Slide numbered tiles across a 4×4 board. Matching tiles merge and double. Plan ahead, because the board fills up fast.',
    genre: 'puzzle',
    tags: ['Strategy', 'Relaxing'],
    players: '1 Player',
    playtime: '5–15 min',
    controls: 'Arrow keys or swipe',
    cover: 'games/number-merge/cover.webp',
    trending: true,
    rank: 2,
  },
  {
    id: 'brick-breaker',
    title: 'Brick Breaker',
    description:
      'Bounce the ball off your paddle and smash through every pane of a stained-glass window. Keep it in the air: one miss costs a life.',
    genre: 'arcade',
    tags: ['Retro', 'Action'],
    players: '1 Player',
    playtime: '3–8 min',
    controls: 'Mouse or ← →',
    cover: 'games/brick-breaker/cover.webp',
    trending: true,
    rank: 3,
  },
  {
    id: 'word-guess',
    title: 'Word Guess',
    description:
      'Find the hidden five-letter word in six tries. Each guess shows which letters are in the right spot and which are in the word somewhere else.',
    genre: 'word',
    tags: ['Daily', 'Vocabulary'],
    players: '1 Player',
    playtime: '3–5 min',
    controls: 'Keyboard',
    isNew: true,
    trending: true,
    rank: 4,
    cover: 'games/word-guess/cover.webp',
  },
  {
    id: 'mine-field',
    title: 'Mine Field',
    description:
      'Clear the grid without setting off a single mine. Every number tells you how many mines touch that square, so read them carefully.',
    genre: 'puzzle',
    tags: ['Logic', 'Classic'],
    players: '1 Player',
    playtime: '2–10 min',
    controls: 'Click to reveal, right-click to flag',
    cover: 'games/mine-field/cover.webp',
    trending: true,
    rank: 5,
  },
  {
    id: 'memory-match',
    title: 'Memory Match',
    description: 'Flip two cards at a time and find every matching pair. Fewer flips means a better score.',
    genre: 'puzzle',
    tags: ['Memory', 'Casual'],
    players: '1 Player',
    playtime: '2–4 min',
    controls: 'Mouse or touch',
    cover: 'games/memory-match/cover.webp',
    trending: true,
  },
  {
    id: 'launch-lab',
    title: 'Launch Lab',
    cover: 'games/launch-lab/cover.png',
    description:
      'Fire a crash-test dummy from a cannon and see how far it flies. Ride twisters, time the wrecking ball, skim black holes, and spend your cash on bigger cannons and jetpacks.',
    genre: 'arcade',
    tags: ['Launch', 'Upgrades'],
    players: '1 Player',
    playtime: '1–2 min a launch',
    controls: 'Click or Space, Shift / ↑ for jetpack',
    isNew: true,
    trending: true,
  },
  {
    id: 'four-in-a-row',
    title: 'Four in a Row',
    description: 'Drop discs into the grid and be the first to line up four: across, down or diagonally.',
    genre: 'board',
    tags: ['Strategy', 'Versus'],
    players: '1–2 Players',
    playtime: '3–5 min',
    controls: 'Mouse or 1–7 keys',
    cover: 'games/four-in-a-row/cover.webp',
    trending: true,
  },
  {
    id: 'paddle-ball',
    title: 'Paddle Ball',
    description:
      'Tennis on a 1970s poster. Serve, rally, lob and smash your way to game, set and match, against the computer or a friend on the same keyboard. Classic is the table-top original.',
    genre: 'arcade',
    tags: ['Retro', 'Versus'],
    players: '1–2 Players',
    playtime: '2–10 min',
    controls: 'WASD or mouse, Space',
    cover: 'games/paddle-ball/cover.webp',
  },
  {
    id: 'sliding-puzzle',
    title: 'Sliding Puzzle',
    description: 'Fifteen tiles, one gap. Slide them back into order in as few moves as you can.',
    genre: 'puzzle',
    tags: ['Logic', 'Relaxing'],
    players: '1 Player',
    playtime: '2–6 min',
    controls: 'Click or arrow keys',
    cover: 'games/sliding-puzzle/cover.webp',
  },
  {
    id: 'trundlers',
    title: 'Trundlers',
    description:
      'A stream of little blobs marches blindly forward. Hand out jobs (dig, tunnel, bridge, climb, glide, stop or pop) to carve a path and lead enough of them home.',
    genre: 'puzzle',
    tags: ['Puzzle', 'Strategy'],
    players: '1 Player',
    playtime: '2–6 min a level',
    controls: 'Mouse; 1–7 pick a job, P pause, F fast, N pop all, arrows scroll',
    isNew: true,
    trending: true,
  },
  {
    id: 'sudoku',
    title: 'Sudoku',
    description:
      'Fill the grid so every row, column and 3×3 box contains the digits 1 to 9. Pure logic, no guessing required.',
    genre: 'puzzle',
    tags: ['Logic', 'Numbers'],
    players: '1 Player',
    playtime: '10–30 min',
    controls: 'Mouse and number keys',
    cover: 'games/sudoku/cover.webp',
    isNew: true,
  },
  {
    id: 'atom-works',
    title: 'The Shipyards',
    cover: 'games/atom-works/cover.webp',
    description:
      'Build spaceships with programmable robot arms. Rooms arrive on pads; join them into one hull, upgrade workshops into command decks, then make your yard faster, cheaper and smaller. 25 puzzles, endless random orders and a log of every ship you build.',
    genre: 'puzzle',
    tags: ['Programming', 'Engineering'],
    players: '1 Player',
    playtime: '10–40 min a puzzle',
    controls: 'Mouse; scroll or Q to turn parts; type R L E C G D P O F B X Y W V to program; Ctrl+Z undo',
    isNew: true,
    trending: true,
  },
  {
    id: 'tic-tac-toe',
    title: 'Tic-Tac-Toe',
    description: 'Three in a row wins. Play a friend on the same screen or take on the computer.',
    genre: 'board',
    tags: ['Quick', 'Versus'],
    players: '1–2 Players',
    playtime: '1 min',
    controls: 'Mouse or 1–9 keys',
    cover: 'games/tic-tac-toe/cover.webp',
  },
  {
    id: 'ace-high',
    title: 'Boomtown',
    description:
      'A poker roguelike where your cards are the stages of a firework. Stack up to five, light the bottom one and let your poker hand go off at the top. The order you stack them in decides how far away you’re seen, from the end of the road to the Sun. It grew out of Ace High.',
    genre: 'board',
    tags: ['Cards', 'Roguelike', 'Fireworks'],
    players: '1 Player',
    playtime: '20–45 min a run',
    controls: 'Mouse or touch. Keys: 1–8 stack cards, Enter ignite, D redraw, ↑ ↓ move a stage',
    cover: 'games/ace-high/cover.webp',
    isNew: true,
    trending: true,
  },
  {
    id: 'word-scramble',
    title: 'Word Scramble',
    description: 'Unscramble the letters to find as many words as you can before the clock runs out.',
    genre: 'word',
    tags: ['Vocabulary', 'Timed'],
    players: '1 Player',
    playtime: '2 min',
    controls: 'Keyboard',
    cover: 'games/word-scramble/cover.webp',
  },
];
