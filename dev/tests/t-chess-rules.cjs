// Chess without a page: the rules against published move counts, how games end, how moves are written, the six
// levels, and every puzzle solved.
//   node dev/tests/t-chess-rules.cjs
global.window = global;
for (const file of ['rules', 'engine', 'puzzles']) require(`../../games/chess/${file}.js`);
const R = WorkGames.chess.rules;
const E = WorkGames.chess.makeEngine(R);

let bad = 0;
const check = (ok, what) => {
  if (ok) return;
  bad += 1;
  console.log(`FAIL ${what}`);
};
const play = (words, start = R.START) => {
  const p = R.position(start);
  for (const text of words.split(' ').filter(Boolean)) {
    const m = R.find(p, text);
    if (!m) throw new Error(`${text} is not a move in ${R.fen(p)}`);
    R.make(p, m);
  }
  return p;
};
const timed = (name, fn) => {
  const from = Date.now();
  const words = fn();
  console.log(`${name}: ${words} (${((Date.now() - from) / 1000).toFixed(1)} s)`);
};

// The number of ways to play on for so many moves, from positions made to trip up move generators. The right
// numbers are common knowledge among chess programmers.
timed('move counts', () => {
  const count = (p, depth) => {
    let n = 0;
    for (const m of R.moves(p)) {
      if (depth === 1) n += 1;
      else {
        R.make(p, m);
        n += count(p, depth - 1);
        R.undo(p);
      }
    }
    return n;
  };
  const table = [
    [R.START, 4, 197281],
    ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, 97862],
    ['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 4, 43238],
    ['r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 3, 9467],
    ['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3, 62379],
    ['r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', 3, 89890],
  ];
  for (const [fen, depth, want] of table) {
    const p = R.position(fen);
    const got = count(p, depth);
    check(got === want, `${fen}, ${depth} deep: ${got} instead of ${want}`);
    check(R.fen(p) === fen, `${fen} came back as ${R.fen(p)}`);
    for (const m of R.moves(p)) {
      R.make(p, m);
      const fresh = R.position(R.fen(p));
      check(fresh.lo === p.lo && fresh.hi === p.hi, `the key is off after ${R.text(m)} in ${fen}`);
      R.undo(p);
    }
  }
  return `${table.length} positions`;
});

timed('endings', () => {
  const ends = [
    ['mate', 0, play('e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7')],
    ['mate', 8, play('f2f3 e7e5 g2g4 d8h4')],
    ['stalemate', null, R.position('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')],
    ['material', null, R.position('8/8/4k3/8/8/3NK3/8/8 w - - 0 1')],
    ['fifty', null, play('a1a2', '7k/8/8/8/8/8/8/R3K3 w - - 99 90')],
    ['repetition', null, play('g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8')],
  ];
  for (const [kind, winner, p] of ends) {
    const got = R.result(p);
    check(got && got.kind === kind && got.winner === winner, `${R.fen(p)} should be ${kind}, not ${JSON.stringify(got)}`);
  }
  check(R.result(play('g1f3 g8f6 f3g1 f6g8')) === null, 'twice the same position is not a draw yet');
  check(R.canMate(R.position('7k/8/8/8/8/8/P7/K7 w - - 0 1'), 0) && !R.canMate(R.position('7k/8/8/8/8/8/P7/K7 w - - 0 1'), 8), 'a pawn can still win on time, a bare king cannot');
  return `${ends.length} ways`;
});

timed('writing moves', () => {
  const cases = [
    ['r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'e1g1', 'O-O'],
    ['r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1', 'e8c8', 'O-O-O'],
    ['7k/P7/8/8/8/8/8/K7 w - - 0 1', 'a7a8q', 'a8=Q+'],
    ['7k/P7/8/8/8/8/8/K7 w - - 0 1', 'a7a8n', 'a8=N'],
    ['4k3/8/8/8/8/8/4K3/R6R w - - 0 1', 'a1d1', 'Rad1'],
    ['4k3/8/8/R7/8/8/4K3/R7 w - - 0 1', 'a1a3', 'R1a3'],
    ['4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', 'e5d6', 'exd6'],
    ['6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1', 'a1a8', 'Ra8#'],
  ];
  for (const [fen, move, want] of cases) {
    const p = R.position(fen);
    const m = R.find(p, move);
    check(m && R.san(p, m) === want, `${move} in ${fen} is written ${m && R.san(p, m)}, not ${want}`);
  }
  return `${cases.length} moves`;
});

timed('puzzles', () => {
  const seen = new Set();
  let n = 0;
  for (const [long, list] of Object.entries(WorkGames.chess.PUZZLES)) {
    for (const fen of list) {
      const p = R.position(`${fen} 0 1`);
      const k = Number(long);
      n += 1;
      check(!seen.has(fen.split(' ')[0]), `${fen} is there twice`);
      seen.add(fen.split(' ')[0]);
      check(E.mateLength(p, k) === k, `${fen} is not mate in ${k}`);
      check(E.mates(p, k).length === 1, `${fen} has more than one first move`);
      // Play it out as the page does.
      const moves = [];
      for (let left = k; ; left--) {
        const { move } = E.answer({ do: 'first', left, start: `${fen} 0 1`, moves });
        const out = E.answer({ do: 'solve', left, move, start: `${fen} 0 1`, moves });
        check(out.ok, `${fen}: the page would refuse the right answer`);
        moves.push(move);
        if (out.mate || !out.ok) {
          check(moves.length === k * 2 - 1, `${fen} was over after ${moves.length} half moves`);
          break;
        }
        moves.push(out.reply);
      }
    }
  }
  return `${n} solved`;
});

timed('levels', () => {
  const names = Object.keys(E.LEVELS);
  // Every level plays a whole game, with legal moves only.
  for (const level of names) {
    const p = R.position();
    for (let i = 0; i < 24 && !R.result(p); i++) {
      const { move } = E.choose(p, level, 100 + i, 60);
      check(R.moves(p).includes(move), `${level} played ${move && R.text(move)} in ${R.fen(p)}`);
      if (!R.moves(p).includes(move)) break;
      R.make(p, move);
    }
  }
  // Each of the first four beats the one before it more often than not.
  const words = [];
  for (const [weak, strong, games] of [['beginner', 'easy', 20], ['easy', 'medium', 16], ['medium', 'hard', 14]]) {
    let points = 0;
    for (let g = 0; g < games; g++) {
      const p = R.position();
      let over = null;
      for (let i = 0; i < 200 && !(over = R.result(p)); i++) R.make(p, E.choose(p, (p.side >> 3) === g % 2 ? strong : weak, g * 1000 + i).move);
      points += !over || over.winner === null ? 0.5 : over.winner >> 3 === g % 2 ? 1 : 0;
    }
    words.push(`${strong} ${points} of ${games} against ${weak}`);
    check(points > games * 0.6, `${strong} got only ${points} of ${games} against ${weak}`);
  }
  return words.join(', ');
});

console.log(bad ? `${bad} checks FAILED` : 'chess rules: PASS');
process.exitCode = bad ? 1 : 0;
