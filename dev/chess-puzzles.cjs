// Makes the checkmate puzzles of Chess: games/chess/puzzles.js. Development only.
//
//   node dev/chess-puzzles.cjs find <seconds> <file>     play games and keep the good mates (run a few at once)
//   node dev/chess-puzzles.cjs pick <file>...            choose the best of them and write puzzles.js
//
// The computer plays itself, badly enough to get mated. A position is kept when exactly one first move forces
// mate in 1, 2 or 3 and nothing mates sooner. Every puzzle comes out of such a game, so none is anybody else's.
const fs = require('fs');
const path = require('path');

global.window = global;
const root = path.join(__dirname, '..');
require(path.join(root, 'games/chess/rules.js'));
require(path.join(root, 'games/chess/engine.js'));
const R = WorkGames.chess.rules;
const E = WorkGames.chess.makeEngine(R);
const WORTH = [0, 1, 3, 3, 5, 9, 0];

const count = (p, side) => {
  let n = 0;
  for (let s = 0; s < 120; s++) if (!(s & 0x88) && p.b[s] && (p.b[s] & 8) === side) n += WORTH[p.b[s] & 7];
  return n;
};

/** What makes a puzzle nice: giving something up, a quiet move, not being far ahead already. */
function judge(p, n, m) {
  const us = p.side;
  const kind = p.b[R.from(m)] & 7;
  const taken = p.b[R.to(m)] & 7;
  const lead = count(p, us) - count(p, us ^ 8);
  const men = [...p.b].filter((v, s) => v && !(s & 0x88)).length;
  const choices = R.moves(p).length;
  R.make(p, m);
  const check = R.inCheck(p);
  const answers = R.moves(p);
  const given = answers.some((a) => R.to(a) === R.to(m)) ? WORTH[R.promotion(m) || kind] - WORTH[taken] : 0;
  let last = '';
  // Follow the longest defence to see what gives mate in the end.
  const q = R.position(R.fen(p));
  for (let k = n - 1; k > 0; k--) {
    R.make(q, E.hold(q, k));
    const next = E.mateIn(q, E.mateLength(q, k));
    last = `${q.b[R.from(next)] & 7}${R.name(R.to(next))}`;
    R.make(q, next);
  }
  R.undo(p);
  if (n === 1) last = `${kind}${R.name(R.to(m))}`;
  const nice = Math.max(0, given) * 6 + (check ? 0 : n > 1 ? 14 : 0) + (kind !== R.QUEEN ? 5 : 0) + (R.promotion(m) && R.promotion(m) !== R.QUEEN ? 20 : 0) - (taken ? 5 : 0) - Math.max(0, lead - 3) * 1.5 + Math.max(0, -lead) * 1.2;
  const hard = choices * 0.5 + (check ? 0 : 16) + Math.max(0, given) * 2 + answers.length * 1.5 + (taken ? -6 : 0) + (kind === R.QUEEN ? -4 : 0);
  return { nice: Math.round(nice), hard: Math.round(hard), men, last };
}

if (process.argv[2] === 'find') {
  const until = Date.now() + Number(process.argv[3]) * 1000;
  const out = fs.createWriteStream(process.argv[4], { flags: 'a' });
  const seen = new Set();
  const found = [0, 0, 0, 0];
  while (Date.now() < until) {
    const p = R.position();
    const had = {};
    const levels = ['beginner', 'easy', 'easy', 'medium'];
    const who = [levels[(Math.random() * 4) | 0], levels[(Math.random() * 4) | 0]];
    for (let ply = 0; ply < 130 && !R.result(p) && Date.now() < until; ply++) {
      if (ply > 13) {
        // A quick look first: proving that there is no mate takes far longer.
        const quick = E.think(p, { depth: 5, nodes: 15000 }).score;
        const n = quick > E.MATE - 200 ? E.mateLength(p, 3) : 0;
        if (n && !had[n] && !(n < 3 && had[n + 1] && Math.random() < 0.6)) {
          const first = E.mates(p, n);
          const place = R.fen(p).split(' ').slice(0, 4).join(' ');
          if (first.length === 1 && !seen.has(place)) {
            const about = judge(p, n, first[0]);
            if (about.men > 6 && about.nice > (n === 1 ? 2 : 6)) {
              seen.add(place);
              had[n] = true;
              found[n] += 1;
              out.write(`${JSON.stringify({ n, fen: `${place} 0 1`, move: R.text(first[0]), ...about })}\n`);
            }
          }
        }
      }
      R.make(p, E.choose(p, who[p.side >> 3], Math.random() * 2 ** 32).move);
    }
  }
  out.end();
  console.log(`mate in 1: ${found[1]}, in 2: ${found[2]}, in 3: ${found[3]}`);
} else {
  const all = [...new Map(process.argv.slice(3).flatMap((f) => fs.readFileSync(f, 'utf8').trim().split('\n')).map((l) => JSON.parse(l)).map((o) => [o.fen, o])).values()];
  const lists = {};
  for (const n of [1, 2, 3]) {
    const kinds = {};
    const chosen = [];
    const sides = { w: 0, b: 0 };
    for (const o of all.filter((q) => q.n === n).sort((a, b) => b.nice - a.nice)) {
      // Not the same picture again and again, and as many for one army as for the other.
      const key = o.last;
      const side = o.fen.split(' ')[1];
      const first = `${o.last[0]}${R.position(o.fen).b[R.square(o.move)] & 7}`;
      if ((kinds[key] || 0) >= 2 || (kinds[first] || 0) >= (n === 1 ? 14 : 9) || sides[side] >= 20) continue;
      const p = R.position(o.fen);
      if (E.mateLength(p, 3) !== n || E.mates(p, n).length !== 1) throw new Error(`Not a mate in ${n}: ${o.fen}`);
      kinds[key] = (kinds[key] || 0) + 1;
      kinds[first] = (kinds[first] || 0) + 1;
      sides[side] += 1;
      chosen.push(o);
      if (chosen.length === 40) break;
    }
    lists[n] = chosen.sort((a, b) => a.hard - b.hard).map((o) => o.fen.replace(/ 0 1$/, ''));
    console.log(`mate in ${n}: ${lists[n].length} of ${all.filter((q) => q.n === n).length}`);
  }
  const text = Object.entries(lists).map(([n, l]) => `  ${n}: [\n${l.map((f) => `    '${f}',`).join('\n')}\n  ],`).join('\n');
  fs.writeFileSync(path.join(root, 'games/chess/puzzles.js'), `// Chess: positions with a forced checkmate in 1, 2 or 3 moves, easy ones first. In each, only one first move\n// does it. Made by dev/chess-puzzles.cjs, which also explains where they come from; dev/tests/t-chess-rules.cjs\n// checks them all.\nWorkGames.chess.PUZZLES = {\n${text}\n};\n`);
}
