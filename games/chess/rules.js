// Chess: the rules. No page code, so it also runs in Node and inside the engine's worker (engine.js sends
// makeRules there as text, so nothing in it may use anything from outside).
//
// A square is a number: 16 × rank + file, both from 0 (a1 = 0, h8 = 119). A square with a bit of 0x88 set is off
// the board, which makes that test one step. A piece is its kind (1 pawn, 2 knight, 3 bishop, 4 rook, 5 queen,
// 6 king) plus 8 if it is black. A move is one number: from, to << 7, promotion << 14, flag << 17.
window.WorkGames = window.WorkGames || {};
WorkGames.chess = WorkGames.chess || {};
WorkGames.chess.makeRules = function makeRules() {
  'use strict';
  const PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
  const WHITE = 0, BLACK = 8;
  const EP = 1, CASTLE = 2, DOUBLE = 3; // flags
  const LETTERS = '.PNBRQK';
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const HOPS = [-33, -31, -18, -14, 14, 18, 31, 33];
  const DIAGONAL = [-17, -15, 15, 17];
  const STRAIGHT = [-16, -1, 1, 16];
  const ALL = [...DIAGONAL, ...STRAIGHT];
  // Castling rights: 1 white short, 2 white long, 4 black short, 8 black long. What a move from or to a
  // square leaves of them:
  const KEEP = new Uint8Array(128).fill(15);
  KEEP[0] = 13; KEEP[4] = 12; KEEP[7] = 14; KEEP[112] = 7; KEEP[116] = 3; KEEP[119] = 11;

  // A number for every piece on every square, so a position can be told by the sum of its parts.
  let seed = 20250117;
  const dice = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) | 0;
  };
  const table = (n) => Int32Array.from({ length: n }, dice);
  const LO = table(2048), HI = table(2048); // [piece << 7 | square]
  const LO_CASTLE = table(16), HI_CASTLE = table(16), LO_EP = table(128), HI_EP = table(128);
  const LO_SIDE = dice(), HI_SIDE = dice();

  const name = (s) => 'abcdefgh'[s & 7] + ((s >> 4) + 1);
  const square = (n) => ((n.charCodeAt(1) - 49) << 4) | (n.charCodeAt(0) - 97);
  const from = (m) => m & 127;
  const to = (m) => (m >> 7) & 127;
  const promotion = (m) => (m >> 14) & 7;
  const flag = (m) => (m >> 17) & 7;
  const text = (m) => name(from(m)) + name(to(m)) + (promotion(m) ? LETTERS[promotion(m)].toLowerCase() : '');

  // ------------------------------------------------------------------ positions
  function position(fen = START) {
    const [rows, side = 'w', castle = '-', ep = '-', half = '0', full = '1'] = fen.trim().split(/\s+/);
    const p = { b: new Int8Array(128), side: side === 'b' ? BLACK : WHITE, castle: 0, ep: -1, half: Number(half), full: Number(full), kings: [-1, -1], lo: 0, hi: 0, past: [] };
    rows.split('/').forEach((row, i) => {
      let f = 0;
      for (const c of row) {
        if (/\d/.test(c)) f += Number(c);
        else {
          const kind = LETTERS.indexOf(c.toUpperCase());
          const s = ((7 - i) << 4) | f++;
          p.b[s] = kind | (c === c.toUpperCase() ? WHITE : BLACK);
          if (kind === KING) p.kings[p.b[s] >> 3] = s;
        }
      }
    });
    for (const [i, c] of [...'KQkq'].entries()) if (castle.includes(c)) p.castle |= 1 << i;
    if (ep !== '-') p.ep = square(ep);
    for (let s = 0; s < 120; s++) {
      if (!(s & 0x88) && p.b[s]) {
        p.lo ^= LO[(p.b[s] << 7) | s];
        p.hi ^= HI[(p.b[s] << 7) | s];
      }
    }
    p.lo ^= LO_CASTLE[p.castle] ^ (p.ep >= 0 ? LO_EP[p.ep] : 0) ^ (p.side ? LO_SIDE : 0);
    p.hi ^= HI_CASTLE[p.castle] ^ (p.ep >= 0 ? HI_EP[p.ep] : 0) ^ (p.side ? HI_SIDE : 0);
    return p;
  }

  function fen(p) {
    const rows = [];
    for (let r = 7; r >= 0; r--) {
      let row = '';
      let gap = 0;
      for (let f = 0; f < 8; f++) {
        const v = p.b[(r << 4) | f];
        if (!v) gap += 1;
        else {
          const c = LETTERS[v & 7];
          row += (gap || '') + (v & 8 ? c.toLowerCase() : c);
          gap = 0;
        }
      }
      rows.push(row + (gap || ''));
    }
    const castle = [...'KQkq'].filter((_, i) => p.castle & (1 << i)).join('') || '-';
    return `${rows.join('/')} ${p.side ? 'b' : 'w'} ${castle} ${p.ep >= 0 ? name(p.ep) : '-'} ${p.half} ${p.full}`;
  }

  // ------------------------------------------------------------------ attacks
  /** Is this square attacked by that side? */
  function attacked(p, s, by) {
    const b = p.b;
    const down = by === WHITE ? -16 : 16;
    if (!((s + down - 1) & 0x88) && b[s + down - 1] === (PAWN | by)) return true;
    if (!((s + down + 1) & 0x88) && b[s + down + 1] === (PAWN | by)) return true;
    for (let i = 0; i < 8; i++) {
      const t = s + HOPS[i];
      if (!(t & 0x88) && b[t] === (KNIGHT | by)) return true;
    }
    for (let i = 0; i < 8; i++) {
      const d = ALL[i];
      let t = s + d;
      if (t & 0x88) continue;
      if (b[t] === (KING | by)) return true;
      while (!(t & 0x88)) {
        const v = b[t];
        if (v) {
          if ((v & 8) === by && ((v & 7) === QUEEN || (v & 7) === (i < 4 ? BISHOP : ROOK))) return true;
          break;
        }
        t += d;
      }
    }
    return false;
  }
  const inCheck = (p, side = p.side) => attacked(p, p.kings[side >> 3], side ^ 8);

  // ------------------------------------------------------------------ moves
  /**
   * Write the moves of the side to move into a list from place n on, and return where they end. Some may leave
   * the king in check: whoever plays them has to look. loud: only captures and promotions to a queen.
   */
  function generate(p, list, n, loud) {
    const b = p.b;
    const us = p.side;
    const up = us ? -16 : 16;
    const last = us ? 0 : 7;
    const home = us ? 6 : 1;
    for (let s = 0; s < 120; s++) {
      if (s & 0x88) {
        s += 7;
        continue;
      }
      const v = b[s];
      if (!v || (v & 8) !== us) continue;
      const kind = v & 7;
      if (kind === PAWN) {
        const one = s + up;
        if (!b[one]) {
          if (one >> 4 === last) {
            list[n++] = s | (one << 7) | (QUEEN << 14);
            if (!loud) for (let k = ROOK; k >= KNIGHT; k--) list[n++] = s | (one << 7) | (k << 14);
          } else if (!loud) {
            list[n++] = s | (one << 7);
            if (s >> 4 === home && !b[one + up]) list[n++] = s | ((one + up) << 7) | (DOUBLE << 17);
          }
        }
        for (let d = -1; d < 2; d += 2) {
          const t = one + d;
          if (t & 0x88) continue;
          if (b[t] && (b[t] & 8) !== us) {
            if (t >> 4 === last) for (let k = QUEEN; k >= (loud ? QUEEN : KNIGHT); k--) list[n++] = s | (t << 7) | (k << 14);
            else list[n++] = s | (t << 7);
          } else if (t === p.ep) list[n++] = s | (t << 7) | (EP << 17);
        }
        continue;
      }
      if (kind === KNIGHT || kind === KING) {
        const steps = kind === KNIGHT ? HOPS : ALL;
        for (let i = 0; i < 8; i++) {
          const t = s + steps[i];
          if (!(t & 0x88) && (b[t] ? (b[t] & 8) !== us : !loud)) list[n++] = s | (t << 7);
        }
        if (kind === KING && !loud) {
          const rights = us ? p.castle >> 2 : p.castle;
          if (rights & 3 && !attacked(p, s, us ^ 8)) {
            if (rights & 1 && !b[s + 1] && !b[s + 2] && !attacked(p, s + 1, us ^ 8)) list[n++] = s | ((s + 2) << 7) | (CASTLE << 17);
            if (rights & 2 && !b[s - 1] && !b[s - 2] && !b[s - 3] && !attacked(p, s - 1, us ^ 8)) list[n++] = s | ((s - 2) << 7) | (CASTLE << 17);
          }
        }
        continue;
      }
      for (let i = kind === ROOK ? 4 : 0; i < (kind === BISHOP ? 4 : 8); i++) {
        const d = ALL[i];
        for (let t = s + d; !(t & 0x88); t += d) {
          if (b[t]) {
            if ((b[t] & 8) !== us) list[n++] = s | (t << 7);
            break;
          }
          if (!loud) list[n++] = s | (t << 7);
        }
      }
    }
    return n;
  }

  function lift(p, s) {
    p.lo ^= LO[(p.b[s] << 7) | s];
    p.hi ^= HI[(p.b[s] << 7) | s];
    p.b[s] = 0;
  }
  function put(p, s, v) {
    p.b[s] = v;
    p.lo ^= LO[(v << 7) | s];
    p.hi ^= HI[(v << 7) | s];
  }

  /** Play a move. undo(p) takes it back. */
  function make(p, m) {
    const a = m & 127;
    const z = (m >> 7) & 127;
    const f = (m >> 17) & 7;
    const v = p.b[a];
    const us = p.side;
    const hit = f === EP ? z + (us ? 16 : -16) : z;
    const taken = p.b[hit];
    p.past.push({ m, taken, castle: p.castle, ep: p.ep, half: p.half, lo: p.lo, hi: p.hi });
    if (taken) lift(p, hit);
    lift(p, a);
    put(p, z, (m >> 14) & 7 ? ((m >> 14) & 7) | us : v);
    if ((v & 7) === KING) p.kings[us >> 3] = z;
    if (f === CASTLE) {
      const short = z > a;
      lift(p, short ? z + 1 : z - 2);
      put(p, short ? z - 1 : z + 1, ROOK | us);
    }
    if (p.ep >= 0) {
      p.lo ^= LO_EP[p.ep];
      p.hi ^= HI_EP[p.ep];
      p.ep = -1;
    }
    if (f === DOUBLE) {
      // Only worth remembering if a pawn stands ready to take it.
      const foe = PAWN | (us ^ 8);
      if ((!((z - 1) & 0x88) && p.b[z - 1] === foe) || (!((z + 1) & 0x88) && p.b[z + 1] === foe)) {
        p.ep = (a + z) >> 1;
        p.lo ^= LO_EP[p.ep];
        p.hi ^= HI_EP[p.ep];
      }
    }
    const rights = p.castle & KEEP[a] & KEEP[z];
    if (rights !== p.castle) {
      p.lo ^= LO_CASTLE[p.castle] ^ LO_CASTLE[rights];
      p.hi ^= HI_CASTLE[p.castle] ^ HI_CASTLE[rights];
      p.castle = rights;
    }
    p.half = taken || (v & 7) === PAWN ? 0 : p.half + 1;
    if (us) p.full += 1;
    p.side ^= 8;
    p.lo ^= LO_SIDE;
    p.hi ^= HI_SIDE;
  }

  function undo(p) {
    const q = p.past.pop();
    const a = q.m & 127;
    const z = (q.m >> 7) & 127;
    const f = (q.m >> 17) & 7;
    p.side ^= 8;
    const us = p.side;
    if (us) p.full -= 1;
    p.b[a] = (q.m >> 14) & 7 ? PAWN | us : p.b[z];
    p.b[z] = 0;
    if (q.taken) p.b[f === EP ? z + (us ? 16 : -16) : z] = q.taken;
    if ((p.b[a] & 7) === KING) p.kings[us >> 3] = a;
    if (f === CASTLE) {
      const short = z > a;
      p.b[short ? z + 1 : z - 2] = ROOK | us;
      p.b[short ? z - 1 : z + 1] = 0;
    }
    p.castle = q.castle;
    p.ep = q.ep;
    p.half = q.half;
    p.lo = q.lo;
    p.hi = q.hi;
    return q;
  }

  /** The moves that are really allowed, as a list; only those from one square if it is given. */
  function moves(p, only = -1) {
    const list = [];
    const n = generate(p, list, 0, false);
    const us = p.side;
    const out = [];
    for (let i = 0; i < n; i++) {
      if (only >= 0 && (list[i] & 127) !== only) continue;
      make(p, list[i]);
      if (!attacked(p, p.kings[us >> 3], us ^ 8)) out.push(list[i]);
      undo(p);
    }
    return out;
  }
  const find = (p, words) => moves(p).find((m) => text(m) === words);

  // ------------------------------------------------------------------ the end of a game
  /** How many times this position has been on the board, this time included. */
  function repeats(p) {
    let n = 1;
    for (let i = p.past.length - 2; i >= 0 && i >= p.past.length - p.half; i -= 2) if (p.past[i].lo === p.lo && p.past[i].hi === p.hi) n += 1;
    return n;
  }

  /** Can this side still give mate with what it has, whatever the other side does? A lone knight or bishop can't. */
  function canMate(p, side) {
    let light = 0;
    for (let s = 0; s < 120; s++) {
      if (s & 0x88 || !p.b[s] || (p.b[s] & 8) !== side) continue;
      const kind = p.b[s] & 7;
      if (kind === PAWN || kind === ROOK || kind === QUEEN) return true;
      if (kind !== KING) light += 1;
    }
    return light > 1;
  }

  function bare(p) {
    const colours = new Set(); // the squares bishops stand on
    let knights = 0;
    let bishops = 0;
    for (let s = 0; s < 120; s++) {
      if (s & 0x88 || !p.b[s]) continue;
      const kind = p.b[s] & 7;
      if (kind === PAWN || kind === ROOK || kind === QUEEN) return false;
      if (kind === KNIGHT) knights += 1;
      if (kind === BISHOP) {
        bishops += 1;
        colours.add(((s >> 4) + s) & 1);
      }
    }
    return knights + bishops < 2 || (!knights && colours.size === 1);
  }

  /** Null while the game goes on, or { kind, winner }: mate, stalemate, material, fifty, repetition. */
  function result(p) {
    if (!moves(p).length) return inCheck(p) ? { kind: 'mate', winner: p.side ^ 8 } : { kind: 'stalemate', winner: null };
    if (bare(p)) return { kind: 'material', winner: null };
    if (p.half >= 100) return { kind: 'fifty', winner: null };
    if (repeats(p) >= 3) return { kind: 'repetition', winner: null };
    return null;
  }

  /** The way a move is written down: Nf3, exd5, O-O, e8=Q+. Ask before the move is played. */
  function san(p, m) {
    const a = from(m);
    const z = to(m);
    const kind = p.b[a] & 7;
    let out;
    if (flag(m) === CASTLE) out = z > a ? 'O-O' : 'O-O-O';
    else {
      const takes = p.b[z] || flag(m) === EP;
      if (kind === PAWN) out = (takes ? `${name(a)[0]}x` : '') + name(z) + (promotion(m) ? `=${LETTERS[promotion(m)]}` : '');
      else {
        const twins = moves(p).filter((o) => to(o) === z && from(o) !== a && p.b[from(o)] === p.b[a]);
        let which = '';
        if (twins.length) {
          if (!twins.some((o) => (from(o) & 7) === (a & 7))) which = name(a)[0];
          else if (!twins.some((o) => from(o) >> 4 === a >> 4)) which = name(a)[1];
          else which = name(a);
        }
        out = LETTERS[kind] + which + (takes ? 'x' : '') + name(z);
      }
    }
    make(p, m);
    if (inCheck(p)) out += moves(p).length ? '+' : '#';
    undo(p);
    return out;
  }

  return {
    PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING, WHITE, BLACK, EP, CASTLE, DOUBLE, START, LETTERS,
    name, square, from, to, promotion, flag, text, position, fen, attacked, inCheck, generate, make, undo, moves, find, repeats, canMate, result, san,
  };
};
WorkGames.chess.rules = WorkGames.chess.makeRules();
