// Chess: the computer. It searches ahead (alpha-beta with a table of positions it has seen), weighs up what it
// finds, and also solves "mate in 3" exactly. No page code: it runs in Node for the tests, and in the game in a
// worker, so the board never stops while it thinks. makeEngine is sent there as text, so nothing in it may
// use anything from outside but R, the rules.
WorkGames.chess.makeEngine = function makeEngine(R) {
  'use strict';
  const MATE = 30000;
  const WORTH = [0, 100, 325, 335, 500, 975, 0];
  const LATE = [0, 125, 315, 345, 540, 1000, 0]; // in an endgame

  // ------------------------------------------------------------------ what a piece is worth where it stands
  // [kind][square], from White's side, in the middlegame and in the endgame.
  const MID = [];
  const END = [];
  for (let kind = 0; kind < 7; kind++) {
    const mid = new Int16Array(128);
    const end = new Int16Array(128);
    for (let s = 0; s < 120; s++) {
      if (s & 0x88) continue;
      const f = s & 7;
      const r = s >> 4;
      const wing = Math.abs(f - 3.5) - 0.5; // 0 in the middle files, 3 at the edge
      const row = Math.abs(r - 3.5) - 0.5;
      const middle = 3 - Math.max(wing, row); // 3 in the four centre squares, 0 at the edge
      let m = 0;
      let e = 0;
      if (kind === 1) {
        m = [0, 0, 2, 8, 16, 32, 60, 0][r] + (wing === 0 ? [0, -14, 6, 24, 30, 26, 20, 0][r] : wing === 1 ? [0, 0, 2, 8, 12, 12, 10, 0][r] : 0) - (wing === 3 ? 4 : 0);
        e = [0, 0, 6, 16, 34, 62, 100, 0][r];
      } else if (kind === 2) {
        m = -34 + middle * 16 + (r > 2 && r < 6 ? 8 : 0) - (r === 0 ? 8 : 0);
        e = -30 + middle * 14;
      } else if (kind === 3) {
        m = -12 + middle * 7 + (Math.abs(f - r) < 2 || Math.abs(f + r - 7) < 2 ? 7 : 0) - (r === 0 ? 8 : 0);
        e = -10 + middle * 6;
      } else if (kind === 4) {
        m = (r === 6 ? 18 : 0) + (r === 0 && wing < 2 ? 10 : 0) - (wing === 3 && r < 6 ? 5 : 0);
        e = r === 6 ? 14 : r > 2 ? 5 : 0;
      } else if (kind === 5) {
        m = -6 + middle * 4 - (r > 1 && r < 5 ? 2 : 0);
        e = -20 + middle * 14;
      } else if (kind === 6) {
        m = r === 0 ? [22, 34, 14, -8, 0, -6, 34, 24][f] : r === 1 ? -14 - (3 - wing) * 8 : -42 - r * 6 - (3 - wing) * 6;
        e = -34 + middle * 20 - (r === 0 ? 6 : 0);
      }
      mid[s] = Math.round(m + WORTH[kind]);
      end[s] = Math.round(e + LATE[kind]);
    }
    MID.push(mid);
    END.push(end);
  }
  const PASSED = [0, 6, 12, 26, 52, 92, 140, 0];
  const HOPS = [-33, -31, -18, -14, 14, 18, 31, 33];
  const RAYS = [-17, -15, 15, 17, -16, -1, 1, 16];
  const SHELTER = [0, 0, 18, 18, 40, 76, 0]; // how much an attacker near the king counts

  const files = [new Int8Array(10), new Int8Array(10)]; // pawns on each file (from 1), for White and Black
  const front = [new Int8Array(10), new Int8Array(10)]; // the least advanced pawn of a file, counted from its own side
  const at = new Int16Array(32);

  /** How good a position is for the side to move, in hundredths of a pawn. */
  function weigh(p) {
    const b = p.b;
    let mid = 0;
    let end = 0;
    let phase = 0;
    let n = 0;
    let bare = 0; // how many pawns there are
    const bishops = [0, 0];
    files[0].fill(0);
    files[1].fill(0);
    front[0].fill(9);
    front[1].fill(9);
    for (let s = 0; s < 120; s++) {
      if (s & 0x88) {
        s += 7;
        continue;
      }
      const v = b[s];
      if (!v) continue;
      at[n++] = s;
      if ((v & 7) === 1) {
        const c = v >> 3;
        const r = c ? 7 - (s >> 4) : s >> 4;
        const f = (s & 7) + 1;
        files[c][f] += 1;
        if (r < front[c][f]) front[c][f] = r;
        bare += 1;
      }
    }
    const danger = [0, 0]; // to the white and the black king
    for (let i = 0; i < n; i++) {
      const s = at[i];
      const v = b[s];
      const kind = v & 7;
      const c = v >> 3;
      const sign = c ? -1 : 1;
      const t = c ? s ^ 0x70 : s;
      let m = MID[kind][t];
      let e = END[kind][t];
      const f = (s & 7) + 1;
      const foe = c ^ 1;
      if (kind === 1) {
        const r = t >> 4;
        if (files[c][f] > 1) {
          m -= 9;
          e -= 14;
        }
        if (!files[c][f - 1] && !files[c][f + 1]) {
          m -= 12;
          e -= 12;
        }
        // Passed: no enemy pawn in front of it on its own or the next files.
        if (7 - front[foe][f] <= r && 7 - front[foe][f - 1] <= r && 7 - front[foe][f + 1] <= r) {
          m += PASSED[r] >> 1;
          e += PASSED[r];
          const king = p.kings[foe];
          const goal = s + (c ? -16 : 16);
          e += 4 * r * (Math.max(Math.abs((king >> 4) - (goal >> 4)), Math.abs((king & 7) - (goal & 7))) - 3) >> 1;
        }
      } else if (kind === 6) {
        // Its own pawns in front of it.
        if (t >> 4 < 2) {
          let cover = 0;
          for (let d = -1; d < 2; d++) {
            const g = f + d;
            if (g < 1 || g > 8) continue;
            const r = front[c][g];
            cover += r === 9 ? -20 : r < 3 ? 9 : 0;
          }
          m += cover;
        }
      } else {
        phase += kind === 5 ? 4 : kind === 4 ? 2 : 1;
        let free = 0;
        const king = p.kings[foe];
        let near = 0;
        if (kind === 2) {
          for (let k = 0; k < 8; k++) {
            const z = s + HOPS[k];
            if (z & 0x88) continue;
            if (!b[z] || b[z] >> 3 !== c) free += 1;
            if (Math.abs((z >> 4) - (king >> 4)) < 2 && Math.abs((z & 7) - (king & 7)) < 2) near += 1;
          }
          m += (free - 4) * 4;
          e += (free - 4) * 4;
        } else {
          for (let k = kind === 4 ? 4 : 0; k < (kind === 3 ? 4 : 8); k++) {
            const d = RAYS[k];
            for (let z = s + d; !(z & 0x88); z += d) {
              if (Math.abs((z >> 4) - (king >> 4)) < 2 && Math.abs((z & 7) - (king & 7)) < 2) near += 1;
              if (b[z]) {
                if (b[z] >> 3 !== c) free += 1;
                break;
              }
              free += 1;
            }
          }
          if (kind === 3) {
            bishops[c] += 1;
            m += (free - 6) * 4;
            e += (free - 6) * 4;
          } else if (kind === 4) {
            m += (free - 7) * 2 + (files[c][f] ? 0 : files[foe][f] ? 12 : 24);
            e += (free - 7) * 4;
          } else {
            m += free - 13;
            e += (free - 13) * 2;
          }
        }
        if (near) danger[foe] += SHELTER[kind] + near * 6;
      }
      mid += sign * m;
      end += sign * e;
    }
    for (let c = 0; c < 2; c++) {
      const sign = c ? -1 : 1;
      if (bishops[c] > 1) {
        mid += sign * 28;
        end += sign * 46;
      }
      mid -= sign * Math.min(260, (danger[c] * danger[c]) >> 8);
    }
    if (phase > 24) phase = 24;
    let score = (mid * phase + end * (24 - phase)) / 24;
    // With a won endgame on the board, drive the lone king to the edge and bring the other one up.
    if (phase < 9 && Math.abs(end) > 350) {
      const c = end > 0 ? 0 : 1;
      const mine = p.kings[c];
      const lone = p.kings[c ^ 1];
      const edge = Math.max(Math.abs((lone >> 4) - 3.5), Math.abs((lone & 7) - 3.5)) + Math.min(Math.abs((lone >> 4) - 3.5), Math.abs((lone & 7) - 3.5));
      const apart = Math.abs((mine >> 4) - (lone >> 4)) + Math.abs((mine & 7) - (lone & 7));
      if (!bare || phase < 6) score += (c ? -1 : 1) * (edge * 9 + (14 - apart) * 5) * (bare ? 0.35 : 1);
    }
    if (p.half > 40) score = (score * (140 - p.half)) / 100; // shuffling about leads to a draw
    return (p.side ? -score : score) + 8 | 0;
  }

  // ------------------------------------------------------------------ searching
  const DEEP = 64;
  const moves = new Int32Array(256 * (DEEP + 2));
  const order = new Int32Array(256 * (DEEP + 2));
  const killers = new Int32Array(2 * (DEEP + 2));
  const history = new Int32Array(16 * 128);
  const SIZE = 1 << 19;
  const keys = new Int32Array(SIZE);
  const keys2 = new Int32Array(SIZE);
  const best = new Int32Array(SIZE);
  const scores = new Int16Array(SIZE);
  const depths = new Int8Array(SIZE);
  const bounds = new Uint8Array(SIZE); // 1 exact, 2 at least, 3 at most

  let nodes = 0;
  let limit = Infinity;
  let deadline = Infinity;
  let stop = false;
  const tired = () => {
    if (nodes >= limit || ((nodes & 1023) === 0 && Date.now() > deadline)) stop = true;
    return stop;
  };

  /** Has this position been on the board before? Once more is enough: it can be repeated again. */
  function seen(p) {
    const past = p.past;
    for (let i = past.length - 2; i >= 0 && i >= past.length - p.half; i -= 2) if (past[i].lo === p.lo && past[i].hi === p.hi) return true;
    return false;
  }

  function rank(p, start, end, first, ply) {
    const b = p.b;
    for (let i = start; i < end; i++) {
      const m = moves[i];
      const z = (m >> 7) & 127;
      let k;
      if (m === first) k = 1 << 30;
      else if (b[z] || (m >> 14) & 7 || (m >> 17) === 1) k = (1 << 24) + (WORTH[b[z] & 7] << 4) - (b[m & 127] & 7) * 16 + (((m >> 14) & 7) === 5 ? 9000 : 0);
      else if (m === killers[ply * 2]) k = (1 << 23) + 1;
      else if (m === killers[ply * 2 + 1]) k = 1 << 23;
      else k = history[(b[m & 127] << 7) | z];
      order[i] = k;
    }
  }
  /** Bring the best of what is left to place i. */
  function pick(i, end) {
    let top = i;
    for (let j = i + 1; j < end; j++) if (order[j] > order[top]) top = j;
    if (top !== i) {
      const m = moves[i];
      const k = order[i];
      moves[i] = moves[top];
      order[i] = order[top];
      moves[top] = m;
      order[top] = k;
    }
    return moves[i];
  }

  /** Play out the captures, so a position is never weighed in the middle of an exchange. */
  function settle(p, alpha, beta, ply, quiet) {
    nodes += 1;
    if (tired()) return 0;
    const us = p.side;
    const check = quiet < 2 && R.inCheck(p);
    let top = -MATE + ply;
    if (!check) {
      top = weigh(p);
      if (top >= beta || ply >= DEEP) return top;
      if (top > alpha) alpha = top;
    } else if (ply >= DEEP) return weigh(p);
    const calm = top;
    const start = ply * 256;
    const end = R.generate(p, moves, start, !check);
    rank(p, start, end, 0, ply);
    for (let i = start; i < end; i++) {
      const m = pick(i, end);
      if (!check && calm + WORTH[p.b[(m >> 7) & 127] & 7] + ((m >> 14) & 7 ? 900 : 0) + 180 < alpha) continue;
      R.make(p, m);
      if (R.attacked(p, p.kings[us >> 3], us ^ 8)) {
        R.undo(p);
        continue;
      }
      const score = -settle(p, -beta, -alpha, ply + 1, quiet + 1);
      R.undo(p);
      if (stop) return 0;
      if (score > top) {
        top = score;
        if (score > alpha) alpha = score;
        if (alpha >= beta) break;
      }
    }
    return top;
  }

  function search(p, depth, alpha, beta, ply, skip) {
    if (ply && (p.half >= 100 || seen(p))) return 0;
    const us = p.side;
    const check = R.inCheck(p);
    if (check) depth += 1;
    if (depth <= 0) return settle(p, alpha, beta, ply, 0);
    if (ply >= DEEP) return weigh(p);
    nodes += 1;
    if (tired()) return 0;

    const slot = p.lo & (SIZE - 1);
    let first = 0;
    if (keys[slot] === p.lo && keys2[slot] === p.hi) {
      first = best[slot];
      if (depths[slot] >= depth && ply) {
        let s = scores[slot];
        if (s > MATE - 200) s -= ply;
        else if (s < 200 - MATE) s += ply;
        const k = bounds[slot];
        if (k === 1 || (k === 2 && s >= beta) || (k === 3 && s <= alpha)) return s;
      }
    }

    const wide = beta - alpha > 1;
    if (!check && !wide && Math.abs(beta) < MATE - 200) {
      const now = weigh(p);
      // So far ahead that a few moves can't change it.
      if (depth < 4 && now - 110 * depth >= beta) return now;
      // Give the other side a free move: if that doesn't help it, this line is good enough.
      if (skip && depth > 2 && now >= beta && pieces(p, us)) {
        const ep = p.ep;
        const kept = { lo: p.lo, hi: p.hi, half: p.half };
        pass(p);
        const score = -search(p, depth - 3 - (depth > 6 ? 1 : 0), -beta, 1 - beta, ply + 1, false);
        pass(p);
        p.ep = ep;
        p.lo = kept.lo;
        p.hi = kept.hi;
        p.half = kept.half;
        if (stop) return 0;
        if (score >= beta) return score > MATE - 200 ? beta : score;
      }
    }

    const start = ply * 256;
    const end = R.generate(p, moves, start, false);
    rank(p, start, end, first, ply);
    let top = -Infinity;
    let which = 0;
    let played = 0;
    const from = alpha;
    for (let i = start; i < end; i++) {
      const m = pick(i, end);
      const quiet = order[i] < 1 << 23;
      R.make(p, m);
      if (R.attacked(p, p.kings[us >> 3], us ^ 8)) {
        R.undo(p);
        continue;
      }
      played += 1;
      let score;
      if (played === 1) score = -search(p, depth - 1, -beta, -alpha, ply + 1, true);
      else {
        // The first move is probably the best. Look at the others less closely, and again only if one surprises.
        const less = quiet && !check && depth > 2 && played > 3 ? 1 + (played > 10 ? 1 : 0) + (depth > 6 ? 1 : 0) : 0;
        score = -search(p, depth - 1 - less, -alpha - 1, -alpha, ply + 1, true);
        if (score > alpha && less) score = -search(p, depth - 1, -alpha - 1, -alpha, ply + 1, true);
        if (score > alpha && score < beta) score = -search(p, depth - 1, -beta, -alpha, ply + 1, true);
      }
      R.undo(p);
      if (stop) return 0;
      if (score > top) {
        top = score;
        which = m;
        if (score > alpha) alpha = score;
        if (alpha >= beta) {
          if (order[i] <= (1 << 23) + 1) {
            if (killers[ply * 2] !== m) {
              killers[ply * 2 + 1] = killers[ply * 2];
              killers[ply * 2] = m;
            }
            const h = (p.b[m & 127] << 7) | ((m >> 7) & 127);
            history[h] = Math.min(1 << 22, history[h] + depth * depth);
          }
          break;
        }
      }
    }
    if (!played) return check ? ply - MATE : 0;
    keys[slot] = p.lo;
    keys2[slot] = p.hi;
    best[slot] = which;
    scores[slot] = top > MATE - 200 ? top + ply : top < 200 - MATE ? top - ply : top;
    depths[slot] = depth;
    bounds[slot] = top >= beta ? 2 : top > from ? 1 : 3;
    return top;
  }

  function pieces(p, side) {
    for (let s = 0; s < 120; s++) {
      if (s & 0x88) continue;
      const v = p.b[s];
      if (v && (v & 8) === side && (v & 7) > 1 && (v & 7) < 6) return true;
    }
    return false;
  }
  // Skipping a turn needs numbers of its own, or the table would take it for the real position.
  function pass(p) {
    p.side ^= 8;
    p.lo ^= 0x3c6ef372;
    p.hi ^= 0x1f83d9ab;
    p.ep = -1;
    p.half = 0;
  }

  function begin({ nodes: n = Infinity, ms = Infinity }) {
    nodes = 0;
    limit = n;
    deadline = Date.now() + ms;
    stop = false;
    killers.fill(0);
    for (let i = 0; i < history.length; i++) history[i] >>= 3;
  }

  /** The best line from here as the table remembers it. */
  function line(p, first, most) {
    const out = [];
    let m = first;
    while (m && out.length < most) {
      if (!R.moves(p).includes(m)) break;
      out.push(m);
      R.make(p, m);
      const slot = p.lo & (SIZE - 1);
      m = keys[slot] === p.lo && keys2[slot] === p.hi && !seen(p) ? best[slot] : 0;
    }
    for (let i = 0; i < out.length; i++) R.undo(p);
    return out;
  }

  /**
   * The best move: { move, score, depth, line }. It looks one step further each time, until the depth, the
   * number of positions or the time runs out.
   */
  function think(p, { depth = DEEP, nodes: n, ms } = {}) {
    begin({ nodes: n, ms });
    let out = null;
    let guess = 0;
    for (let d = 1; d <= depth; d++) {
      let wide = d > 4 ? 40 : Infinity;
      let score;
      for (;;) {
        score = search(p, d, Math.max(-Infinity, guess - wide), Math.min(Infinity, guess + wide), 0, true);
        if (stop || (score > guess - wide && score < guess + wide)) break;
        wide = wide > 500 ? Infinity : wide * 4;
      }
      if (stop) break;
      guess = score;
      const slot = p.lo & (SIZE - 1);
      out = { move: best[slot], score, depth: d };
      if (Math.abs(score) > MATE - 200 && MATE - Math.abs(score) <= d) break;
      if (Date.now() - (deadline - (ms || 0)) > (ms || Infinity) * 0.55) break; // no time for a deeper look
    }
    if (!out) out = { move: R.moves(p)[0], score: 0, depth: 0 }; // stopped before the first look was done
    out.line = line(p, out.move, 8);
    out.nodes = nodes;
    return out;
  }

  // ------------------------------------------------------------------ levels
  // depth: moves looked ahead. slip: how far off its idea of a move may be, in hundredths of a pawn.
  // blind: how often it doesn't see the best answer at all. Best is limited by positions, not by time alone, so
  // a fast PC doesn't make it a different opponent.
  const LEVELS = {
    beginner: { depth: 1, slip: 170, blind: 0.45 },
    easy: { depth: 1, slip: 75, blind: 0.15 },
    medium: { depth: 2, slip: 75, blind: 0.1 },
    hard: { depth: 2, slip: 14, blind: 0.02 },
    expert: { depth: 3, slip: 20, blind: 0.02 },
    master: { nodes: 1400000, ms: 3500, slip: 0, blind: 0 },
  };

  // Well-known ways to start, so games don't all begin alike.
  const BOOK = `
    e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O|e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O|e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Be7 O-O O-O|
    e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6|e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5 Bd3|e4 e5 Nc3 Nf6 Bc4 Nc6 d3 Bb4|e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5 Bb4 O-O O-O|
    e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2 e5 Nb3 Be7|e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 d6 Be2 e6|e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6 Bd3 Nf6 O-O Qc7|e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be2 Bg7 O-O O-O|e4 c5 c3 Nf6 e5 Nd5 d4 cxd4 Nf3 Nc6|
    e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7 e5 Nfd7|e4 e6 d4 d5 Nd2 Nf6 e5 Nfd7 Bd3 c5 c3 Nc6|e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6|e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5|e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6|e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7 Be2 O-O O-O|
    d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6 Bh4|d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5 e3 e6|d4 d5 c4 c6 Nf3 Nf6 Nc3 e6 e3 Nbd7|d4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5 O-O a6|d4 d5 Nf3 Nf6 Bf4 c5 e3 Nc6 c3 Qb6|d4 d5 Bf4 Nf6 e3 e6 Nf3 Bd6 Bg3 O-O|
    d4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5 Nf3 c5|d4 Nf6 c4 e6 Nf3 b6 g3 Bb7 Bg2 Be7 O-O O-O|d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6|d4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7|d4 f5 g3 Nf6 Bg2 g6 Nf3 Bg7 O-O O-O|
    c4 e5 Nc3 Nf6 Nf3 Nc6 g3 d5 cxd5 Nxd5|c4 c5 Nf3 Nf6 g3 b6 Bg2 Bb7 O-O e6|c4 Nf6 Nc3 e6 e4 d5 e5 d4|Nf3 d5 g3 Nf6 Bg2 e6 O-O Be7 d3 O-O|Nf3 Nf6 c4 g6 g3 Bg7 Bg2 O-O O-O d6`;
  let book = null;
  function opening(p, random) {
    if (!book) {
      book = new Map();
      for (const words of BOOK.split('|')) {
        const q = R.position();
        for (const w of words.trim().split(/\s+/)) {
          const m = R.moves(q).find((o) => R.san(q, o).replace(/[+#]/, '') === w);
          if (!m) throw new Error(`The book has a move that isn’t one: ${w} in ${words}`);
          const key = `${q.lo} ${q.hi}`;
          if (!book.has(key)) book.set(key, []);
          book.get(key).push(m);
          R.make(q, m);
        }
      }
    }
    const known = book.get(`${p.lo} ${p.hi}`);
    return known ? known[Math.floor(random() * known.length)] : 0;
  }

  function dice(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** What the computer plays at a level: { move, score }. The seed makes its slips. */
  function choose(p, level, seed = 1, ms = Infinity) {
    const how = LEVELS[level];
    const random = dice(seed);
    for (let i = 0; i < 4; i++) random();
    if (how.blind < 0.4) {
      const known = opening(p, random);
      if (known) return { move: known, score: 0, book: true };
    }
    if (!how.slip) return think(p, { nodes: how.nodes, ms: Math.min(how.ms, ms) });
    // Every move gets a mark, and the mark is off by a bit.
    const legal = R.moves(p);
    begin({ ms: Math.min(4000, ms) });
    let top = null;
    const marks = [];
    let floor = -Infinity; // moves far below the best so far need no exact mark
    for (const m of legal) {
      R.make(p, m);
      const over = R.result(p);
      let score;
      if (over) score = over.kind === 'mate' ? MATE : 0;
      else if (random() < how.blind) score = -weigh(p); // didn't look what the other side could do
      else score = -search(p, how.depth - 1, -Infinity, -floor, 1, true);
      R.undo(p);
      if (stop) break;
      if (score > floor + how.slip * 3) floor = score - how.slip * 3;
      marks.push({ m, score });
    }
    for (const o of marks) {
      const felt = o.score > MATE - 200 ? o.score : o.score + (random() + random() - 1) * 1.6 * how.slip;
      if (!top || felt > top.felt) top = { move: o.m, score: o.score, felt };
    }
    return top || { move: legal[0], score: 0 };
  }

  // ------------------------------------------------------------------ mates
  /** Can the side to move give mate in at most n moves, whatever the answer? Returns the first move, or 0. */
  function mateIn(p, n, only = null) {
    const list = only || R.moves(p);
    // Checks first: that is where mates are.
    const loud = [];
    const rest = [];
    for (const m of list) {
      R.make(p, m);
      (R.inCheck(p) ? loud : rest).push(m);
      R.undo(p);
    }
    for (const m of n === 1 ? loud : [...loud, ...rest]) {
      R.make(p, m);
      const ok = lost(p, n - 1);
      R.undo(p);
      if (ok) return m;
    }
    return 0;
  }
  /** Is the side to move mated now, or in at most n more moves of the other side? */
  function lost(p, n) {
    const answers = R.moves(p);
    if (!answers.length) return R.inCheck(p);
    if (!n) return false;
    for (const a of answers) {
      R.make(p, a);
      const ok = mateIn(p, n);
      R.undo(p);
      if (!ok) return false;
    }
    return true;
  }
  /** The fewest moves to a mate that can't be stopped, up to most; 0 if there is none. */
  function mateLength(p, most) {
    for (let n = 1; n <= most; n++) if (mateIn(p, n)) return n;
    return 0;
  }
  /** Every first move that mates in n. */
  const mates = (p, n) => R.moves(p).filter((m) => mateIn(p, n, [m]));
  /** The answer that holds out longest, for the side being mated in at most n. */
  function hold(p, n) {
    let top = { m: 0, k: -1 };
    for (const m of R.moves(p)) {
      R.make(p, m);
      let k = mateLength(p, n);
      if (!k) k = n + 1;
      // Of answers as good as each other, one that takes something is the most natural.
      k = k * 4 + (p.past[p.past.length - 1].taken ? 2 : 0) + (R.inCheck(p) ? 1 : 0);
      R.undo(p);
      if (k > top.k) top = { m, k };
    }
    return top.m;
  }

  /** A score as the chance to win, from 0 to 1. Being a queen up or two is much the same. */
  const chance = (score) => 1 / (1 + Math.exp(-Math.max(-2000, Math.min(2000, score)) / 270));

  /**
   * Do a job for the game. A job names a position (start and the moves since) and what to do with it:
   *   choose  what the computer plays at a level        best  the best move, for a hint or a review
   *   solve   is this move right in a puzzle with that many moves left, and what is the answer to it?
   *   first   the move that solves a puzzle
   */
  function answer(job) {
    const p = R.position(job.start);
    for (const m of job.moves) R.make(p, m);
    if (job.do === 'choose') return choose(p, job.level, job.seed, job.ms);
    if (job.do === 'best') return think(p, { nodes: job.nodes, ms: job.ms, depth: job.depth });
    if (job.do === 'first') return { move: mateIn(p, mateLength(p, job.left)) };
    if (!mateIn(p, job.left, [job.move])) return { ok: false };
    R.make(p, job.move);
    if (!R.moves(p).length) return { ok: true, mate: true };
    const reply = hold(p, job.left - 1);
    return { ok: true, reply };
  }

  return { MATE, LEVELS, weigh, think, choose, mateIn, mateLength, mates, hold, chance, answer };
};

/**
 * The engine in a worker: ask(job) promises the answer, and stop() drops the job, whose promise then gives null.
 * Where a worker isn't allowed it works on the page itself, between two frames.
 */
WorkGames.chess.thinker = function thinker(signal) {
  'use strict';
  const { makeRules, makeEngine } = WorkGames.chess;
  let worker = null;
  let own = null; // the engine on the page, if there is no worker
  let open = null; // the job being done
  let count = 0;

  function start() {
    if (own || worker) return;
    try {
      const code = `const R = (${makeRules})(); const E = (${makeEngine})(R); onmessage = (e) => postMessage({ n: e.data.n, out: E.answer(e.data) });`;
      const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
      worker = new Worker(url);
      URL.revokeObjectURL(url);
      worker.onmessage = ({ data }) => finish(data.n, data.out);
      worker.onerror = (event) => {
        // Blocked here, or it fell over: do it on the page from now on.
        event.preventDefault();
        worker.terminate();
        worker = null;
        own = makeEngine(WorkGames.chess.rules);
        if (open) onPage(open);
      };
    } catch {
      own = makeEngine(WorkGames.chess.rules);
    }
  }
  function onPage(job) {
    setTimeout(() => open === job && finish(job.n, own.answer({ ...job.what, ms: Math.min(job.what.ms || 700, 700) })), 40);
  }
  function finish(n, out) {
    if (!open || open.n !== n) return;
    const { done } = open;
    open = null;
    done(out);
  }

  function stop() {
    if (!open) return;
    const { done } = open;
    open = null;
    if (worker) worker.terminate();
    worker = null;
    done(null);
  }
  signal.addEventListener('abort', () => {
    stop();
    if (worker) worker.terminate();
  });

  return {
    stop,
    get busy() {
      return Boolean(open);
    },
    ask(what) {
      stop();
      start();
      return new Promise((done) => {
        open = { n: ++count, what, done };
        if (own) onPage(open);
        else worker.postMessage({ ...what, n: count });
      });
    },
  };
};
