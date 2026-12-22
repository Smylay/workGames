// Last Light: endless maps from hand-made pieces, built with wave function collapse (WFC).
// No DOM and no drawing in here, so the tests can run it in Node.
//
// A piece ("module") is a 5x5 floor plan. Two pieces may sit side by side only if their touching edges match.
//   #  wall: blocks walking, light and shots      o  low prop: blocks walking only
//   v  hull breach: nothing to stand on           .  floor
// The map is solved in overlapping blocks, in four passes. Each pass depends only on the pass before it, so any
// place comes out the same whichever way you walk to it, and there are no seams between blocks.
(function (G) {
  'use strict';
  const N = 5;
  const rot = (r) => r.map((_, y) => r.map((_, x) => r[N - 1 - x][y]).join(''));
  const quad = (nw, ne, sw, se) =>
    Array.from({ length: N }, (_, y) =>
      Array.from({ length: N }, (_, x) => {
        const L = y < 2 ? nw : y > 2 ? sw : nw && sw,
          Rr = y < 2 ? ne : y > 2 ? se : ne && se;
        return (x < 2 ? L : x > 2 ? Rr : L && Rr) ? '#' : '.';
      }).join(''),
    );
  const S = '#####',
    H = '#...#',
    F = '.....',
    E = '#....';
  const D = '##.##';
  // Every module has two weights: how often it turns up in tight ground, and in open ground. A slow, smooth field
  // (see zone) says which is which, so the solver makes plains, caverns and hangars instead of an even mix.
  const SETS = {
    // Easy: plains tens of metres wide, broken up by clusters of ruins and rock around the monoliths.
    planet: {
      base: 'open',
      land: ['monolith', 9],
      span: 6,
      lo: 0.2,
      hi: 0.42,
      near: 0,
      mods: [
        ['open', [F, F, F, F, F], 9, 40],
        ['stones', ['.....', '.o...', '.....', '...o.', '.....'], 4, 1.6],
        ['boulder', [F, '.##..', '.##..', '...o.', F], 4, 0.7],
        ['boulders', [F, '.#.o.', '.....', '.o##.', F], 3, 0.15],
        ['outcrop', [F, '.###.', '.##..', '.o...', F], 3, 0.25],
        ['grove', [F, '.o.o.', '..#..', '.o...', F], 1.4, 0.9],
        ['ribs', [F, '.#.#.', F, '.#.#.', F], 0.8, 0.5],
        ['ruin', ['..#..', '..#..', '..#..', '..#..', '..#..'], 4, 0.02],
        ['ruinGap', ['..#..', '..#..', '..o..', '.....', '..#..'], 4.4, 0.02],
        ['ruinBend', ['..#..', '..#..', '..###', F, F], 3.4, 0.02],
        ['ruinTee', ['..#..', '..#..', '#####', F, F], 1, 0.01],
        ['ruinEnd', ['..#..', '..#..', '..o..', F, F], 2.6, 0.3],
        ['ruinDoor', ['..#..', F, F, F, '..#..'], 3, 0.02],
        ['pillars', [F, '.#.#.', F, '.#.#.', F], 2.4, 0.05],
        ['monolith', [F, F, '..#..', F, F], 0.05, 0.05],
        ['mesa', quad(1, 1, 1, 1), 1, 0.01],
        ['mesaEdge', quad(1, 1, 0, 0), 1.3, 0.02],
        ['mesaCorner', quad(1, 0, 0, 0), 1.6, 0.05],
        ['mesaInner', quad(1, 1, 1, 0), 0.6, 0.01],
      ],
    },
    // Medium: big caverns joined by passages and stretches of buried facility.
    caves: {
      base: 'solid',
      land: ['engine', 10],
      span: 4.2,
      lo: 0.4,
      hi: 0.58,
      near: 1,
      mods: [
        ['solid', quad(1, 1, 1, 1), 5, 0.02],
        ['cave', quad(0, 0, 0, 0), 0.05, 16],
        ['stalag', [F, '..o..', F, '.o...', F], 0.05, 4],
        ['pylon', [F, F, '..#..', F, F], 0.05, 1.6],
        ['rubble', [F, '.##..', '..o..', F, F], 0.05, 2],
        ['edge', quad(1, 1, 0, 0), 0.7, 4],
        ['edgeTech', [S, '##o##', F, F, F], 0.5, 2],
        ['edgeMouth', [H, H, F, F, F], 1.5, 2.4],
        ['bay', quad(1, 0, 0, 0), 0.3, 1.6],
        ['nook', quad(1, 1, 1, 0), 2, 1.6],
        ['tunnel', [H, H, H, H, H], 7, 0.3],
        ['tunnelBend', [H, E, E, E, S], 5, 0.1],
        ['tunnelTee', [H, F, F, F, S], 3, 0.1],
        ['wall', [S, F, F, F, F], 0.3, 0.4],
        ['door', [H, F, F, F, F], 0.3, 0.3],
        ['corner', [S, E, E, E, E], 1.6, 0.1],
        ['cornerDoor', [H, E, E, E, E], 1.6, 0.1],
        ['cornerDoor2', [S, F, F, F, E], 0.5, 0.1],
        ['inner', [E, F, F, F, F], 0.1, 0.2],
        ['engine', [F, '.###.', '.###.', '.###.', F], 0.05, 0.05],
      ],
    },
    // Hard: halls, small rooms and one-person ducts. A hangar now and then, usually with a reactor in it.
    station: {
      base: 'solid',
      unit: 1.8,
      land: ['reactor', 13],
      span: 4,
      lo: 0.6,
      hi: 0.72,
      near: 1,
      reach: 2.6,
      mods: [
        ['solid', [S, S, S, S, S], 7, 0.3],
        ['hall', [H, H, H, H, H], 8, 0.5],
        ['bend', [H, E, E, E, S], 6, 0.2],
        ['tee', [H, F, F, F, S], 5, 0.4],
        ['cross', [H, F, F, F, H], 1.6, 0.4],
        ['hallJunk', [H, H, '#o..#', H, H], 4, 0.2],
        ['hallRib', [H, '#..o#', H, H, H], 2, 0.1],
        ['cabin', [H, H, H, H, S], 0.8, 0.1],
        ['duct', [D, D, D, D, D], 4, 0.1],
        ['ductBend', [D, D, '##...', S, S], 3, 0.05],
        ['ductEnd', [D, D, H, H, H], 3, 0.4],
        ['ductSide', [H, H, '#....', H, H], 3, 0.2],
        ['ductRoom', [D, F, F, F, F], 0.1, 0.5],
        ['wall', [S, F, F, F, F], 0.4, 6],
        ['wallProps', [S, '.oo..', F, F, F], 0.3, 2.6],
        ['door', [H, F, F, F, F], 0.5, 2.4],
        ['corner', [S, E, E, E, E], 3, 3.4],
        ['cornerDoor', [H, E, E, E, E], 3.4, 1.4],
        ['cornerDoor2', [S, F, F, F, E], 1.2, 1],
        ['cornerDuct', [D, E, E, E, E], 1, 0.3],
        ['inner', [E, F, F, F, F], 0.2, 0.7],
        ['floor', [F, F, F, F, F], 0.05, 4],
        ['racks', [F, '.o.o.', '.o.o.', '.o.o.', F], 0.1, 1.6],
        ['column', [F, F, '..#..', F, F], 0.1, 1.2],
        ['breach', [F, '.vv..', '.vvv.', '..v..', F], 0.1, 1.4],
        ['crates', [F, '.oo..', '.o...', '...o.', F], 0.1, 1.6],
        ['reactor', [F, '.###.', '.###.', '.###.', F], 0.05, 0.05],
      ],
    },
  };
  function build(set) {
    const tiles = [],
      pats = [],
      pid = (s) => {
        let i = pats.indexOf(s);
        if (i < 0) i = pats.push(s) - 1;
        return i;
      };
    for (const [name, rows, w, w1] of set.mods) {
      let r = rows;
      const seen = new Set();
      const mine = [];
      for (let q = 0; q < 4; q++) {
        const k = r.join();
        if (!seen.has(k)) {
          seen.add(k);
          mine.push({ name, rows: r, rot: q, e: [pid(r[0]), pid(r.map((s) => s[N - 1]).join('')), pid(r[N - 1]), pid(r.map((s) => s[0]).join(''))] });
        }
        r = rot(r);
      }
      for (const t of mine) {
        t.w = w / mine.length;
        t.w1 = w1 / mine.length;
        t.id = tiles.push(t) - 1;
      }
    }
    return { tiles, pats, base: tiles.find((t) => t.name === set.base).id };
  }
  const hash = (a, b, c, d) => {
    let h =
      Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b ^ 0x632be5ab, 0xc2b2ae35) ^ Math.imul(c + 0x27d4eb2f, 0x165667b1) ^ Math.imul(d + 77, 0x9e3779b1);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
    h = Math.imul(h, 0x297a2d39);
    h ^= h >>> 15;
    return h >>> 0;
  };
  const rng = (s) => () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const DX = [0, 1, 0, -1],
    DY = [-1, 0, 1, 0],
    B = 8,
    B1 = B - 1,
    OX = [0, 4, 0, 4],
    OY = [0, 0, 4, 4];

  function World(kind, seed) {
    const set = SETS[kind],
      { tiles, pats, base } = build(set),
      T = tiles.length,
      cache = new Map(),
      stats = { solves: 0, contradictions: 0, kept: 0, ms: 0, pins: 0, pinsLost: 0 };
    const landId = tiles.find((t) => t.name === set.land[0]).id,
      step = set.land[1];
    // Set pieces are pinned first, one per region, and the solver has to grow the map around them.
    const pin = (x, y) => {
      const rx = Math.floor(x / step),
        ry = Math.floor(y / step),
        h = hash(seed, rx, ry, 999);
      return x === rx * step + 2 + (h % (step - 4)) && y === ry * step + 2 + ((h >>> 8) % (step - 4)) ? landId : -1;
    };
    const spot = (rx, ry) => {
      const h = hash(seed, rx, ry, 999);
      return [rx * step + 2 + (h % (step - 4)), ry * step + 2 + ((h >>> 8) % (step - 4))];
    };
    // 0 = tight ground, 1 = open ground: smooth noise a few modules across, and always settled one way round a set piece.
    function zone(x, y) {
      const L = set.span,
        u = x / L,
        v = y / L,
        i = Math.floor(u),
        j = Math.floor(v),
        f = u - i,
        g = v - j,
        a = f * f * (3 - 2 * f),
        b = g * g * (3 - 2 * g),
        n = (p, q) => hash(seed, p, q, 555) / 4294967296;
      const m = (n(i, j) * (1 - a) + n(i + 1, j) * a) * (1 - b) + (n(i, j + 1) * (1 - a) + n(i + 1, j + 1) * a) * b;
      let z = Math.min(1, Math.max(0, (m - set.lo) / (set.hi - set.lo)));
      const [lx, ly] = spot(Math.floor(x / step), Math.floor(y / step)),
        d = Math.hypot(x - lx, y - ly),
        k = Math.min(1, Math.max(0, ((set.reach || 3) - d) / 1.2));
      return z + (set.near - z) * k;
    }
    const blockKey = (k, bx, by) => ((bx + 8192) * 16384 + by + 8192) * 4 + k - 1;
    function solve(k, bx, by) {
      // re-solve the inside of one block, keeping everything around it
      const key = blockKey(k, bx, by),
        hit = cache.get(key);
      if (hit) return hit;
      const t0 = G.performance ? performance.now() : 0;
      const x0 = bx * B + OX[k - 1],
        y0 = by * B + OY[k - 1],
        n = B1 * B1,
        ring = new Uint32Array(n * 4).fill(0xffffffff),
        old = new Int16Array(n);
      for (let j = 0; j < B1; j++)
        for (let i = 0; i < B1; i++) {
          old[j * B1 + i] = at(k - 1, x0 + i, y0 + j);
          for (let d = 0; d < 4; d++) {
            const a = i + DX[d],
              b = j + DY[d];
            if (a < 0 || b < 0 || a >= B1 || b >= B1) ring[(j * B1 + i) * 4 + d] = 1 << tiles[at(k - 1, x0 + a, y0 + b)].e[(d + 2) % 4];
          }
        }
      const W = new Float64Array(n * T),
        LW = new Float64Array(n * T);
      for (let c = 0; c < n; c++) {
        const z = zone(x0 + (c % B1), y0 + ((c / B1) | 0));
        for (let t = 0; t < T; t++) {
          const w = Math.max(1e-6, tiles[t].w + (tiles[t].w1 - tiles[t].w) * z);
          W[c * T + t] = w;
          LW[c * T + t] = w * Math.log(w);
        }
      }
      const R = rng(hash(seed, bx, by, k));
      let best = null,
        bestScore = 1e9;
      for (let tr = 0; tr < 14 && (tr < 5 || !best); tr++) {
        stats.solves++;
        const usePins = tr < 9,
          r = attempt(ring, R, W, LW, usePins ? (i, j) => pin(x0 + i, y0 + j) : () => -1);
        if (!r) {
          stats.contradictions++;
          continue;
        }
        const s = pockets(r);
        if (s < bestScore) {
          best = r;
          bestScore = s;
        }
        if (s <= 1) break;
      }
      if (!best) {
        best = old;
        stats.kept++;
      }
      cache.set(key, best);
      stats.ms += (G.performance ? performance.now() : 0) - t0;
      return best;
    }
    function attempt(ring, R, W, LW, pinAt) {
      const n = B1 * B1,
        open = new Uint8Array(n * T).fill(1),
        cnt = new Int16Array(n).fill(T),
        out = new Int16Array(n).fill(-1),
        q = [],
        inq = new Uint8Array(n);
      let bad = false;
      const push = (c) => {
        if (!inq[c]) {
          inq[c] = 1;
          q.push(c);
        }
      };
      const ban = (c, t) => {
        open[c * T + t] = 0;
        if (--cnt[c] === 0) bad = true;
      };
      for (let c = 0; c < n; c++) {
        const p = pinAt(c % B1, (c / B1) | 0);
        for (let t = 0; t < T; t++) {
          let ok = p < 0 ? t !== landId : t === p;
          for (let d = 0; ok && d < 4; d++) if (!(ring[c * 4 + d] & (1 << tiles[t].e[d]))) ok = false;
          if (!ok) ban(c, t);
        }
        if (bad) return null;
        push(c);
      }
      const run = () => {
        while (q.length) {
          const c = q.pop();
          inq[c] = 0;
          const x = c % B1,
            y = (c / B1) | 0;
          const m = [0, 0, 0, 0];
          for (let t = 0; t < T; t++) if (open[c * T + t]) for (let d = 0; d < 4; d++) m[d] |= 1 << tiles[t].e[d];
          for (let d = 0; d < 4; d++) {
            const a = x + DX[d],
              b = y + DY[d];
            if (a < 0 || b < 0 || a >= B1 || b >= B1) continue;
            const o = b * B1 + a,
              back = (d + 2) % 4;
            let ch = false;
            for (let t = 0; t < T; t++)
              if (open[o * T + t] && !(m[d] & (1 << tiles[t].e[back]))) {
                ban(o, t);
                ch = true;
              }
            if (bad) return false;
            if (ch) push(o);
          }
        }
        return true;
      };
      if (!run()) return null;
      for (let left = n; left > 0; left--) {
        let pick = -1,
          pe = 1e9;
        for (let c = 0; c < n; c++)
          if (out[c] < 0) {
            let sw = 0,
              sl = 0;
            for (let t = 0; t < T; t++)
              if (open[c * T + t]) {
                sw += W[c * T + t];
                sl += LW[c * T + t];
              }
            const e = Math.log(sw) - sl / sw + R() * 1e-3;
            if (e < pe) {
              pe = e;
              pick = c;
            }
          }
        let tot = 0;
        for (let t = 0; t < T; t++) if (open[pick * T + t]) tot += W[pick * T + t];
        let r = R() * tot,
          ch = -1;
        for (let t = 0; t < T; t++)
          if (open[pick * T + t]) {
            ch = t;
            r -= W[pick * T + t];
            if (r <= 0) break;
          }
        out[pick] = ch;
        for (let t = 0; t < T; t++) if (t !== ch && open[pick * T + t]) ban(pick, t);
        push(pick);
        if (!run()) return null;
      }
      return out;
    }
    function pockets(r) {
      // how many separate bits of floor a solved block has (1 is best)
      const n = B1 * N,
        g = new Uint8Array(n * n);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) g[y * n + x] = tiles[r[((y / N) | 0) * B1 + ((x / N) | 0)]].rows[y % N][x % N] === '.' ? 1 : 0;
      let c = 0;
      const st = [];
      for (let i = 0; i < n * n; i++)
        if (g[i] === 1) {
          c++;
          g[i] = 2;
          st.push(i);
          while (st.length) {
            const p = st.pop(),
              x = p % n,
              y = (p / n) | 0;
            if (x > 0 && g[p - 1] === 1) {
              g[p - 1] = 2;
              st.push(p - 1);
            }
            if (x < n - 1 && g[p + 1] === 1) {
              g[p + 1] = 2;
              st.push(p + 1);
            }
            if (y > 0 && g[p - n] === 1) {
              g[p - n] = 2;
              st.push(p - n);
            }
            if (y < n - 1 && g[p + n] === 1) {
              g[p + n] = 2;
              st.push(p + n);
            }
          }
        }
      return c;
    }
    function at(k, x, y) {
      if (k === 0) return base;
      const lx = x - OX[k - 1],
        ly = y - OY[k - 1],
        bx = Math.floor(lx / B),
        by = Math.floor(ly / B),
        i = lx - bx * B,
        j = ly - by * B;
      if (i === B1 || j === B1) return at(k - 1, x, y);
      return solve(k, bx, by)[j * B1 + i];
    }

    // Solving a block takes a few milliseconds, so the game calls scout() every step. It solves at most one missing
    // block near (x, y), earlier passes first, so new ground is ready long before anyone walks on it.
    let wanted = [],
      wantedAt = '';
    function scout(x, y, r = 10) {
      const spotKey = (x >> 1) + ',' + (y >> 1);
      if (spotKey !== wantedAt) {
        wantedAt = spotKey;
        wanted = [];
        for (let k = 1; k <= 4; k++) {
          const q = r + (4 - k) * B,
            b0 = Math.floor((x - q - OX[k - 1]) / B),
            b1 = Math.floor((x + q - OX[k - 1]) / B),
            c0 = Math.floor((y - q - OY[k - 1]) / B),
            c1 = Math.floor((y + q - OY[k - 1]) / B),
            row = [];
          for (let j = c0; j <= c1; j++)
            for (let i = b0; i <= b1; i++) if (!cache.has(blockKey(k, i, j))) row.push([k, i, j, Math.hypot(i * B + 4 - x, j * B + 4 - y)]);
          wanted.push(...row.sort((a, b) => a[3] - b[3]));
        }
        wanted.reverse();
      }
      while (wanted.length) {
        const [k, i, j] = wanted.pop();
        if (cache.has(blockKey(k, i, j))) continue;
        solve(k, i, j);
        return true;
      }
      return false;
    }

    // ---------------------------------------------------------------- what the game asks about
    // One record per piece: c holds a code per cell. 0 floor, 1 wall, 2 prop, 3 breach, 9 floor not checked yet.
    const CODE = { '#': 1, o: 2, v: 3, '.': 9 },
      recs = new Map();
    let lx = NaN,
      ly = NaN,
      last = null;
    function piece(x, y) {
      if (x === lx && y === ly) return last;
      const key = (x + 32768) * 65536 + y + 32768;
      let r = recs.get(key);
      if (!r) {
        const tile = tiles[at(4, x, y)],
          c = new Uint8Array(N * N);
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) c[j * N + i] = CODE[tile.rows[j][i]];
        r = { x, y, tile, c, cut: false };
        recs.set(key, r);
      }
      lx = x;
      ly = y;
      last = r;
      return r;
    }
    const raw = (cx, cy) => {
      const x = Math.floor(cx / N),
        y = Math.floor(cy / N);
      return piece(x, y).c[(cy - y * N) * N + cx - x * N];
    };
    const set1 = (cx, cy, v) => {
      const x = Math.floor(cx / N),
        y = Math.floor(cy / N);
      piece(x, y).c[(cy - y * N) * N + cx - x * N] = v;
    };
    // A sealed pocket of floor is turned into wall, so nothing you can see is unreachable by accident.
    const POCKET = 500;
    function code(cx, cy) {
      const v = raw(cx, cy);
      if (v !== 9) return v;
      const seen = new Set([(cx + 1e6) * 4e6 + cy + 1e6]),
        st = [cx, cy];
      let joined = false;
      while (st.length && seen.size < POCKET && !joined) {
        const y = st.pop(),
          x = st.pop();
        for (let d = 0; d < 4; d++) {
          const a = x + DX[d],
            b = y + DY[d],
            q = raw(a, b);
          if (q === 0) {
            joined = true;
            break;
          }
          const k = (a + 1e6) * 4e6 + b + 1e6;
          if (q === 9 && !seen.has(k)) {
            seen.add(k);
            st.push(a, b);
          }
        }
      }
      const to = joined || seen.size >= POCKET ? 0 : 1;
      for (const k of seen) set1(Math.floor(k / 4e6) - 1e6, (k % 4e6) - 1e6, to);
      return to;
    }
    /** Turn wall into floor (a shortcut opening). Returns the pieces that changed. */
    function carve(cells) {
      const hit = new Set();
      for (const [cx, cy] of cells) {
        if (raw(cx, cy) !== 1) continue;
        const r = piece(Math.floor(cx / N), Math.floor(cy / N));
        if (r.tile.id === landId) continue;
        set1(cx, cy, 0);
        r.cut = true;
        hit.add(r);
      }
      return hit;
    }
    function start() {
      for (let r = 0; r < 60; r++)
        for (let y = -r; y <= r; y++)
          for (let x = -r; x <= r; x++) if (Math.max(Math.abs(x), Math.abs(y)) === r && code(x * N + 2, y * N + 2) === 0) return [x * N + 2, y * N + 2];
      return [2, 2];
    }
    /** Set pieces whose middle is between lo and hi pieces from (x, y). */
    function landmarks(x, y, lo, hi) {
      const out = [],
        q = Math.ceil(hi / step) + 1,
        bx = Math.floor(x / step),
        by = Math.floor(y / step);
      for (let j = by - q; j <= by + q; j++)
        for (let i = bx - q; i <= bx + q; i++) {
          const [a, b] = spot(i, j),
            d = Math.hypot(a - x, b - y);
          if (d >= lo && d <= hi) out.push({ x: a, y: b, d });
        }
      return out;
    }
    /** Shortest walk between two cells, as a coroutine so a long search can be spread over many frames. Returns [[x, y], ...] or null. */
    function* route(ax, ay, bx, by, limit = 60000) {
      const K = (x, y) => (x + 1e6) * 4e6 + y + 1e6,
        from = new Map([[K(ax, ay), -1]]),
        cost = new Map([[K(ax, ay), 0]]),
        buckets = [];
      let low = 0,
        n = 0,
        solved = stats.solves;
      const push = (f, x, y) => {
        (buckets[f] = buckets[f] || []).push(x, y);
        if (f < low) low = f;
      };
      push(Math.abs(bx - ax) + Math.abs(by - ay), ax, ay);
      while (low < buckets.length) {
        const b = buckets[low];
        if (!b || !b.length) {
          low++;
          continue;
        }
        const y = b.pop(),
          x = b.pop(),
          k = K(x, y),
          g = cost.get(k);
        if (low !== g + Math.abs(bx - x) + Math.abs(by - y)) continue;
        if (x === bx && y === by) {
          const path = [];
          for (let q = k; q !== -1; q = from.get(q)) path.push([Math.floor(q / 4e6) - 1e6, (q % 4e6) - 1e6]);
          return path.reverse();
        }
        if (++n > limit) return null;
        if (n % 64 === 0 || stats.solves !== solved) {
          solved = stats.solves;
          yield n;
        }
        for (let d = 0; d < 4; d++) {
          const u = x + DX[d],
            v = y + DY[d];
          if (code(u, v) !== 0) continue;
          const q = K(u, v),
            c = g + 1;
          if (cost.has(q) && cost.get(q) <= c) continue;
          cost.set(q, c);
          from.set(q, k);
          push(c + Math.abs(bx - u) + Math.abs(by - v), u, v);
        }
      }
      return null;
    }
    return {
      kind,
      seed,
      N,
      U: set.unit || 1.6,
      tiles,
      landId,
      landStep: step,
      stats,
      piece,
      code,
      carve,
      start,
      scout,
      landmarks,
      route,
      zone,
      land: spot,
      hash: (x, y, s = 0) => hash(seed, x, y, s) / 4294967296,
    };
  }
  G.LastLightWorld = { World, SETS, N };
  if (typeof module !== 'undefined') module.exports = G.LastLightWorld;
})(typeof window !== 'undefined' ? window : globalThis);
