// The Shipyards: everything drawn on the board. Rooms that are joined share one hull, whose outline
// is worked out from which rooms are linked, so any shape the player builds gets a proper ship.
// Nothing here knows about the rules; game.js passes in rooms, links and positions.
//
// A model is { cells: [[q, r, element, turn]], bonds: [[i, j]] }. Lengths are in hex radii, so two
// neighbouring rooms are √3 apart. `turn` is how many 60° steps the room itself has been turned.
WorkGames.shipyardArt = (() => {
  const SQ3 = Math.sqrt(3);
  const TAU = Math.PI * 2;
  const STEP = Math.PI / 3;
  const DIRS = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]]; // clockwise on screen, from east

  const SILVER = '#d5dee8';
  const BLACK = '#06090e';
  const FONT = '"Shipyard Sans", "Century Gothic", "Trebuchet MS", sans-serif';

  // Keys are the element codes that puzzles, saved designs and lab codes use.
  // cap: the shape of the room when it is the end of a ship. crisp: cut corners, not rounded ones.
  const ROOMS = {
    H: { color: '#dbe4ee', cap: 'dock' },
    O: { color: '#45a2ff', cap: 'round' },
    C: { color: '#ff6d5c', cap: 'round' },
    N: { color: '#5bd06c', cap: 'round' },
    S: { color: '#9fadc0', cap: 'box', crisp: true },
    Fe: { color: '#ff9a3a', cap: 'wedge', crisp: true, tier: 1 },
    Cu: { color: '#23cfc4', cap: 'wedge', crisp: true, tier: 2 },
    Ag: { color: '#a98bff', cap: 'round', crisp: true, tier: 3 },
    Au: { color: '#ffd13d', cap: 'prow', crisp: true, tier: 4 },
    Sp: { color: '#ff74c9', cap: 'box', crisp: true },
    Z: { color: '#7e8da3', cap: 'box', crisp: true },
  };
  const TOOLS = {
    bonder: '#a78bff', tribonder: '#a78bff', unbonder: '#ff7b7b', disposal: '#8fa0b5',
    duplicator: '#4fd6a8', charger: '#ffd13d', fuser: '#ff9a3a', neutralizer: '#6cb8ff',
  };
  const ARM_COLORS = [
    '#ffb84a', '#38d6e0', '#ff6f9f', '#7fe06a', '#b39cff', '#ff8a4c', '#f2f5f9', '#8fb8ff',
    '#ffe08a', '#4fd6a8', '#ff9ad8', '#d7f06a', '#9fe8ff', '#ff6b6b', '#d3a6ff', '#aab8ca',
  ];
  const GRIPS = { arm: [0], piston: [0], twin: [0, 3], tri: [0, 2, 4], hexa: [0, 1, 2, 3, 4, 5] };

  // ================================================================ small helpers
  const at = (q, r) => [SQ3 * (q + r / 2), 1.5 * r];
  const disc = (g, x, y, r) => {
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
  };
  const seg = (g, a, b) => {
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
  };
  function hex(g, x, y, k) {
    g.beginPath();
    for (let i = 0; i < 6; i++) g.lineTo(x + k * Math.cos(STEP * i - STEP / 2), y + k * Math.sin(STEP * i - STEP / 2));
    g.closePath();
  }
  function star(g, x, y, R, r, n) {
    g.beginPath();
    for (let i = 0; i < n * 2; i++) {
      const a = (Math.PI / n) * i - Math.PI / 2;
      const k = i % 2 ? r : R;
      g.lineTo(x + k * Math.cos(a), y + k * Math.sin(a));
    }
    g.closePath();
  }
  /** Mix a #rrggbb colour towards white (k > 0) or black (k < 0). */
  function tint(color, k, alpha = 1) {
    const n = parseInt(color.slice(1, 7), 16);
    const to = k > 0 ? 255 : 0;
    const m = Math.abs(k);
    const f = (c) => Math.round(c + (to - c) * m);
    return `rgba(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)},${alpha})`;
  }
  /** Repeatable noise in 0..1, for tiles and stars. */
  const noise = (n) => {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  /** Run fn in a frame whose x axis points from a to b; it gets the distance. */
  function along(g, a, b, fn) {
    g.save();
    g.translate(a[0], a[1]);
    g.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
    fn(Math.hypot(b[0] - a[0], b[1] - a[1]));
    g.restore();
  }
  function label(g, text, x, y, size, color, weight = 700) {
    g.font = `${weight} ${size}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = color;
    g.fillText(text, x, y + size * 0.07);
  }

  // ================================================================ hull outlines
  // The outline is walked room by room. In each room it runs from one join, clockwise, to the next
  // join; the shape of that stretch depends only on the angle between the two and on the room.
  const HALF_NECK = 0.48; // half the width of a joined opening
  const FACE = 0.7; // room centre to its flat sides, leaving a clear gap to a neighbour that isn't linked
  const FLANK = 0.62; // the straight side of a ship three or more rooms long
  const FACE_HALF = FACE * Math.tan(STEP / 2);
  const COS30 = Math.cos(STEP / 2);

  /** Reflect a stretch of outline so it ends at a join n steps round instead of starting at one. */
  function mirrored(points, n) {
    const c = Math.cos(n * STEP);
    const s = Math.sin(n * STEP);
    return points.map(([x, y, r]) => [x * c + y * s, x * s - y * c, r]).reverse();
  }
  /** Where the outline leaves a join of half-width w and meets the side of the room. */
  const shoulder = (w) => (w >= FACE_HALF ? [[(FACE - COS30 * w) * 2, w, 0.05]] : [[FACE, w, 0.04], [FACE, FACE_HALF, 0.1]]);

  /** The corner of a room at `turn` radians: a long curve on plain rooms, a cut corner on crisp ones. */
  function corner(angle, crisp) {
    const R = FACE / COS30;
    if (!crisp) return [[R * Math.cos(angle), R * Math.sin(angle), 0.44]];
    return [-1, 1].map((side) => {
      const a = angle + side * 0.17;
      const k = FACE / Math.cos(STEP / 2 - 0.17);
      return [k * Math.cos(a), k * Math.sin(a), 0.03];
    });
  }

  /** The end of a ship: half of the outline from the straight side to the tip, which points along -x. */
  const CAPS = {
    round: [[-0.3, FLANK, 0.34], [-0.78, 0.38, 0.4]],
    box: [[-0.5, FLANK, 0.05], [-0.74, 0.42, 0.05]],
    wedge: [[-0.24, FLANK, 0.06], [-0.76, 0.3, 0.05]],
    dock: [[-0.36, FLANK, 0.1], [-0.6, 0.45, 0.1], [-0.76, 0.45, 0.06]],
    prow: [[-0.12, FLANK, 0.1], [-0.6, 0.34, 0.3], [-0.85, 0.12, 0.08]],
    engine: [[-0.42, FLANK, 0.05], [-0.62, 0.5, 0.04]],
  };

  /** One room's stretch of outline between joins n steps apart, in a frame where the first join is +x. */
  function stretch(n, room, wa, wb, cap) {
    if (n === 1) {
      const wideA = wa >= FACE_HALF;
      const wideB = wb >= FACE_HALF;
      // Two full joins side by side meet in a notch, so a missing third link stays easy to see.
      if (wideA && wideB) {
        const x = (wb + wa * Math.cos(STEP)) / Math.sin(STEP);
        return [[x, wa, 0.05]];
      }
      if (wideA) return [...shoulder(wa), ...mirrored([[FACE, wb, 0.04]], 1)];
      if (wideB) return [[FACE, wa, 0.04], ...mirrored(shoulder(wb), 1)];
      return [[FACE, wa, 0.04], [FACE, FACE_HALF, 0.1], ...mirrored([[FACE, wb, 0.04]], 1)];
    }
    const from = shoulder(wa);
    const to = mirrored(shoulder(wb), n);
    if (n === 2) return [...from, ...to];
    const x = (FACE - COS30 * FLANK) * 2;
    if (n === 3) return [...from, [x, FLANK, 0.05], [-x, FLANK, 0.05], ...to];
    if (n === 6) {
      const half = [[x, FLANK, 0.05], ...CAPS[cap]];
      return [...from, ...half, ...mirrored(half, 6), ...to];
    }
    const corners = [];
    for (let k = 1; k < n - 1; k++) corners.push(...corner(STEP / 2 + k * STEP, room.crisp));
    return [...from, ...corners, ...to];
  }

  /** Add a closed polygon with rounded corners to a path. Points are [x, y, radius]. */
  function rounded(path, points) {
    const n = points.length;
    points.forEach((p, i) => {
      const a = points[(i + n - 1) % n];
      const b = points[(i + 1) % n];
      const la = Math.hypot(a[0] - p[0], a[1] - p[1]) || 1e-6;
      const lb = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1e-6;
      const ua = [(a[0] - p[0]) / la, (a[1] - p[1]) / la];
      const ub = [(b[0] - p[0]) / lb, (b[1] - p[1]) / lb];
      const half = Math.acos(Math.max(-1, Math.min(1, ua[0] * ub[0] + ua[1] * ub[1]))) / 2;
      const cut = Math.min(p[2] / Math.tan(half || 1e-6), la * 0.5, lb * 0.5);
      const s = [p[0] + ua[0] * cut, p[1] + ua[1] * cut];
      if (i) path.lineTo(...s);
      else path.moveTo(...s);
      if (cut > 1e-4 && half < Math.PI / 2 - 1e-3) path.arcTo(p[0], p[1], p[0] + ub[0] * cut, p[1] + ub[1] * cut, cut * Math.tan(half));
    });
    path.closePath();
  }

  const linkKey = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);

  /**
   * Work out a ship's outline and the extras its shape earns: domes where three rooms are all linked,
   * a hub in a closed ring, a core in the middle of a full cluster, and engines at the back of
   * anything three or more rooms long. grow maps a link to 0..1 while it is still closing up.
   */
  function shape(model, grow = null) {
    const { cells, bonds } = model;
    const index = new Map(cells.map(([q, r], i) => [`${q},${r}`, i]));
    const link = cells.map(() => new Array(6).fill(-1)); // link[i][d]: the room joined to room i in direction d
    const width = new Map();
    for (const [a, b] of bonds) {
      const d = DIRS.findIndex(([dq, dr]) => cells[a][0] + dq === cells[b][0] && cells[a][1] + dr === cells[b][1]);
      if (d < 0) continue;
      link[a][d] = b;
      link[b][(d + 3) % 6] = a;
      const g = grow ? grow.get(linkKey(a, b)) : undefined;
      width.set(linkKey(a, b), g === undefined ? HALF_NECK : 0.1 + (HALF_NECK - 0.1) * g);
    }
    const degree = link.map((l) => l.filter((j) => j >= 0).length);
    const caps = cells.map((c) => (ROOMS[c[2]] || ROOMS.Z).cap);
    const engines = [];
    const spine = longest(cells, link);
    if (spine) {
      // The most important room leads; the engines go on the other end.
      const rank = (i) => (ROOMS[cells[i][2]].tier || 0) * 10 + (cells[i][2] === 'C' ? 1 : 0);
      let [front, back, d] = spine; // d points from back to front
      if (degree[back] > 1 || (degree[front] === 1 && rank(back) > rank(front))) [front, back, d] = [back, front, (d + 3) % 6];
      if (degree[back] === 1) {
        caps[back] = 'engine';
        engines.push([back, d]);
        if (degree[front] === 1 && !['round', 'prow'].includes(caps[front])) caps[front] = 'prow';
      }
    }

    const path = new Path2D();
    const domes = [];
    const w = (i, d) => width.get(linkKey(i, link[i][d]));
    const done = new Set();
    cells.forEach(([q, r, el], i) => {
      if (degree[i]) return;
      const [cx, cy] = at(q, r);
      const points = [];
      for (let k = 0; k < 6; k++) points.push(...corner(STEP / 2 + k * STEP, (ROOMS[el] || ROOMS.Z).crisp));
      rounded(path, points.map(([x, y, rad]) => [x + cx, y + cy, rad]));
    });
    cells.forEach((_, start) => {
      for (let d0 = 0; d0 < 6; d0++) {
        if (link[start][d0] < 0 || done.has(`${start}/${d0}`)) continue;
        const points = [];
        const walk = [];
        let i = start;
        let d = d0;
        do {
          done.add(`${i}/${d}`);
          let n = 1;
          while (link[i][(d + n) % 6] < 0) n += 1;
          const [cx, cy] = at(cells[i][0], cells[i][1]);
          const c = Math.cos(d * STEP);
          const s = Math.sin(d * STEP);
          for (const [x, y, rad] of stretch(n, ROOMS[cells[i][2]] || ROOMS.Z, w(i, d), w(i, (d + n) % 6), caps[i])) {
            points.push([cx + x * c - y * s, cy + x * s + y * c, rad]);
          }
          walk.push([i, n]);
          const out = (d + n) % 6;
          i = link[i][out];
          d = (out + 3) % 6;
        } while (i !== start || d !== d0);
        // Three rooms that are all linked enclose nothing, so that hole is closed and gets a dome.
        if (walk.length === 3 && walk.every(([, n]) => n === 1)) {
          const mid = [0, 1].map((k) => walk.reduce((sum, [j]) => sum + at(cells[j][0], cells[j][1])[k], 0) / 3);
          const ready = Math.min(...walk.map(([j], k) => width.get(linkKey(j, walk[(k + 1) % 3][0])))) / HALF_NECK;
          domes.push([...mid, Math.max(0, ready * 2 - 1)]);
          if (ready >= 1) continue;
        }
        rounded(path, points);
      }
    });

    const hubs = [];
    const seen = new Set();
    for (const [q, r] of cells) {
      for (const [dq, dr] of [...DIRS, [0, 0]]) {
        const c = [q + dq, r + dr];
        const k = c.join();
        if (seen.has(k)) continue;
        seen.add(k);
        const ring = DIRS.map(([a, b]) => index.get(`${c[0] + a},${c[1] + b}`));
        if (!ring.every((j, i) => j !== undefined && link[j][(i + 2) % 6] === ring[(i + 1) % 6])) continue;
        hubs.push([...at(...c), index.has(k) ? 'core' : 'hub', index.get(k)]);
      }
    }
    return { path, domes, hubs, engines, degree };
  }

  /** The longest straight run of three or more linked rooms with an open end, as [end, end, direction]. */
  function longest(cells, link) {
    let best = null;
    cells.forEach((_, i) => {
      for (let d = 0; d < 6; d++) {
        if (link[i][(d + 3) % 6] >= 0 || link[i][d] < 0) continue; // not the start of a run
        let j = i;
        let n = 1;
        while (link[j][d] >= 0) {
          j = link[j][d];
          n += 1;
        }
        const tips = [i, j].filter((e) => link[e].filter((x) => x >= 0).length === 1).length;
        if (n < 3 || !tips) continue;
        const score = n * 10 + tips;
        if (!best || score > best.score || (score === best.score && Math.min(i, j) < Math.min(best.run[0], best.run[1]))) best = { score, run: j < i ? [j, i, d] : [i, j, (d + 3) % 6] };
      }
    });
    return best && best.run;
  }

  // ================================================================ rooms
  /** The room's symbol, about 1 unit across each way, scaled by k. cut is the colour behind it. */
  function icon(g, el, k, ink, cut) {
    g.save();
    g.scale(k, k);
    g.fillStyle = ink;
    g.strokeStyle = ink;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    ICONS[el](g, ink, cut);
    g.restore();
  }
  const poly = (g, points) => {
    g.beginPath();
    for (const p of points) g.lineTo(...p);
    g.closePath();
    g.fill();
  };
  const ICONS = {
    H(g) {
      disc(g, 0, 0, 0.62);
      g.lineWidth = 0.26;
      g.stroke();
      disc(g, 0, 0, 0.2);
      g.fill();
    },
    C(g) {
      disc(g, 0, -0.44, 0.38);
      g.fill();
      g.beginPath();
      g.moveTo(-0.8, 0.82);
      g.bezierCurveTo(-0.8, -0.16, 0.8, -0.16, 0.8, 0.82);
      g.closePath();
      g.fill();
    },
    O(g, ink, cut) {
      g.beginPath();
      g.moveTo(0, -1);
      g.bezierCurveTo(0.2, -0.5, 0.7, -0.05, 0.7, 0.28);
      g.arc(0, 0.28, 0.7, 0, Math.PI);
      g.bezierCurveTo(-0.7, -0.05, -0.2, -0.5, 0, -1);
      g.fill();
      g.strokeStyle = cut;
      g.lineWidth = 0.15;
      g.beginPath();
      g.arc(0, 0.28, 0.4, 0.2, 1.4);
      g.stroke();
    },
    N(g) {
      g.lineWidth = 0.2;
      seg(g, [0, 0.9], [0, -0.1]);
      g.stroke();
      for (const [x, y, d] of [[-0.95, -0.42, 0.34], [0.95, -0.85, 0.02]]) {
        g.beginPath();
        g.moveTo(0, d);
        g.quadraticCurveTo(x * 0.05, y - 0.05, x, y);
        g.quadraticCurveTo(x * 0.95, d + 0.1, 0, d);
        g.fill();
      }
    },
    S(g, ink, cut) {
      g.beginPath();
      g.roundRect(-0.78, -0.7, 1.56, 1.4, 0.16);
      g.fill();
      g.fillStyle = cut;
      g.fillRect(-0.78, -0.24, 1.56, 0.15);
      g.fillRect(-0.17, -0.24, 0.34, 0.42);
    },
    Fe(g, ink, cut) {
      const teeth = [];
      for (let i = 0; i < 32; i++) {
        const a = (TAU / 32) * (i - 1.5);
        const r = i % 4 < 2 ? 0.95 : 0.68;
        teeth.push([Math.cos(a) * r, Math.sin(a) * r]);
      }
      poly(g, teeth);
      g.fillStyle = cut;
      disc(g, 0, 0, 0.32);
      g.fill();
    },
    Cu(g, ink, cut) {
      poly(g, [[-0.24, -0.85], [0.24, -0.85], [0.24, -0.22], [0.78, 0.76], [-0.78, 0.76], [-0.24, -0.22]]);
      g.lineWidth = 0.2;
      g.stroke();
      seg(g, [-0.38, -0.88], [0.38, -0.88]);
      g.stroke();
      g.fillStyle = cut;
      for (const bubble of [[-0.2, 0.46, 0.15], [0.2, 0.2, 0.11]]) {
        disc(g, ...bubble);
        g.fill();
      }
    },
    Ag(g, ink, cut) {
      disc(g, 0, 0, 0.56);
      g.fill();
      g.rotate(-0.42);
      for (const [color, w, over] of [[cut, 0.38, 0.35], [ink, 0.17, 0.55]]) {
        g.strokeStyle = color;
        g.lineWidth = w;
        g.beginPath();
        g.ellipse(0, 0, 1.02, 0.32, 0, -over, Math.PI + over);
        g.stroke();
      }
    },
    Au(g) {
      star(g, 0, 0.05, 1, 0.45, 5);
      g.fill();
    },
    Sp(g) {
      poly(g, [[0.3, -1], [-0.62, 0.16], [-0.06, 0.16], [-0.3, 1], [0.62, -0.2], [0.06, -0.2]]);
    },
    Z(g) {
      g.lineWidth = 0.17;
      g.setLineDash([0.36, 0.33]);
      disc(g, 0, 0, 0.75);
      g.stroke();
      g.setLineDash([]);
    },
  };

  /** What is inside a room with its roof off, seen from above, in a circle of radius 1. */
  function furnish(g, el, c) {
    const dot = (x, y, r, color) => {
      g.fillStyle = color;
      disc(g, x, y, r);
      g.fill();
    };
    const box = (x, y, w, h, color, rad = 0.05) => {
      for (const [dx, dy, col] of [[0.03, 0.05, 'rgba(8,12,20,.3)'], [0, 0, color]]) {
        g.fillStyle = col;
        g.beginPath();
        g.roundRect(x + dx, y + dy, w, h, rad);
        g.fill();
      }
    };
    const turned = (a, fn) => {
      g.save();
      g.rotate(a);
      fn();
      g.restore();
    };
    if (INSIDES[el]) INSIDES[el](g, c, { dot, box, turned });
  }
  const INSIDES = {
    H(g, c, { dot, box, turned }) {
      for (let i = 0; i < 6; i++) {
        turned(i * STEP, () => {
          g.fillStyle = '#9aa8ba';
          g.fillRect(0.4, -0.2, 0.62, 0.4);
          dot(0.86, 0, 0.06, '#5fe3a1');
        });
      }
      dot(0, 0, 0.55, '#6d7c91');
      dot(0, 0, 0.48, '#eef3f8');
      dot(0, 0, 0.3, '#8795a8');
      box(-0.24, -0.05, 0.48, 0.1, '#ffd13d');
    },
    C(g, c, { dot, box, turned }) {
      for (let i = 0; i < 3; i++) {
        turned((i * TAU) / 3 - Math.PI / 2, () => {
          box(0.36, -0.27, 0.56, 0.54, '#fff4ec');
          box(0.34, -0.27, 0.34, 0.54, c);
          g.fillStyle = tint(c, 0.35);
          g.fillRect(0.6, -0.27, 0.07, 0.54);
          box(0.74, -0.17, 0.13, 0.34, '#cfe0f5');
        });
      }
      dot(0.03, 0.05, 0.22, 'rgba(8,12,20,.3)');
      dot(0, 0, 0.21, '#f6d7a8');
      dot(0.06, -0.05, 0.05, '#fff');
      dot(-0.08, 0.06, 0.05, '#fff');
    },
    O(g, c, { dot, box }) {
      dot(0, 0, 0.84, '#dfe8f2');
      dot(0, 0, 0.74, '#1456a8');
      dot(0, 0, 0.7, c);
      g.strokeStyle = 'rgba(255,255,255,.75)';
      g.lineWidth = 0.06;
      g.lineCap = 'round';
      for (const [r, a] of [[0.5, 3.5], [0.34, 0.5], [0.52, 1], [0.18, 3.6]]) {
        g.beginPath();
        g.arc(0, 0, r, a, a + 1.1);
        g.stroke();
      }
      box(-0.95, -0.09, 0.42, 0.18, '#f0f4f9');
      box(0.53, -0.09, 0.42, 0.18, '#f0f4f9');
    },
    N(g, c, { dot, box }) {
      for (const y of [-0.62, -0.02, 0.58]) {
        box(-0.78, y - 0.19, 1.56, 0.38, '#4b3423');
        for (let i = 0; i < 6; i++) {
          const x = -0.62 + i * 0.25;
          dot(x, y + (i % 2 ? 0.04 : -0.04), 0.15, i % 3 ? '#3fae52' : '#8fe07a');
          dot(x - 0.04, y - 0.05, 0.06, '#c9f7a8');
          if (i % 3 === 1) dot(x + 0.03, y, 0.055, '#ff5f6d');
        }
      }
    },
    S(g, c, { box }) {
      for (const [x, y, w, h, color] of [
        [-0.72, -0.66, 0.6, 0.6, '#d8a25a'], [-0.04, -0.72, 0.5, 0.46, '#5fa3d9'], [0.04, -0.16, 0.62, 0.62, '#e8edf3'],
        [-0.66, 0.06, 0.58, 0.44, '#d9694f'], [-0.3, 0.56, 0.5, 0.36, '#d8a25a'],
      ]) {
        box(x, y, w, h, color);
        g.strokeStyle = 'rgba(8,12,20,.45)';
        g.lineWidth = 0.05;
        seg(g, [x + w / 2, y], [x + w / 2, y + h]);
        g.stroke();
        g.strokeRect(x + 0.07, y + 0.07, w - 0.14, h - 0.14);
      }
    },
    Fe(g, c, { dot, box }) {
      box(-0.85, -0.78, 1.7, 0.36, '#59677c');
      box(-0.6, -0.7, 0.3, 0.17, '#ff5f5f');
      box(-0.12, -0.68, 0.5, 0.09, '#e9eef5');
      dot(0.56, -0.62, 0.1, '#ffd13d');
      box(-0.6, -0.14, 1.2, 0.86, '#39455a', 0.1);
      g.save();
      g.translate(0, 0.29);
      icon(g, 'Fe', 0.38, '#ffd9a8', '#39455a');
      g.restore();
    },
    Cu(g, c, { dot, box, turned }) {
      for (let i = 0; i < 3; i++) {
        turned((i * TAU) / 3 + Math.PI / 6, () => {
          box(0.5, -0.46, 0.32, 0.92, '#eef6f7');
          dot(0.66, -0.26, 0.1, ['#ff74c9', '#ffd13d', '#7fe06a'][i]);
          dot(0.66, 0.02, 0.07, '#4a8fff');
          dot(0.66, 0.26, 0.1, ['#a98bff', '#ff7b5c', '#ffd13d'][i]);
        });
      }
      dot(0.03, 0.05, 0.31, 'rgba(8,12,20,.3)');
      dot(0, 0, 0.3, '#fff');
      dot(0, 0, 0.2, '#ff74c9');
      dot(-0.06, -0.07, 0.06, '#fff');
    },
    Ag(g, c, { dot, box, turned }) {
      dot(0, 0, 0.88, '#1d1746');
      for (let i = 0; i < 26; i++) dot(Math.cos(i * 2.4) * 0.17 * Math.sqrt(i), Math.sin(i * 2.4) * 0.17 * Math.sqrt(i), 0.02 + noise(i) * 0.025, '#e6e0ff');
      g.strokeStyle = c;
      g.lineWidth = 0.05;
      disc(g, 0, 0, 0.62);
      g.stroke();
      turned(-0.7, () => {
        box(-0.5, -0.2, 0.86, 0.4, '#e9eef5');
        box(0.3, -0.27, 0.32, 0.54, '#c4cfdd');
        g.fillStyle = '#7de3ff';
        g.fillRect(0.58, -0.22, 0.07, 0.44);
        box(-0.66, -0.1, 0.18, 0.2, '#59677c');
      });
    },
    Au(g, c, { dot, box }) {
      dot(0, 0, 0.9, '#3a3f52');
      g.lineCap = 'butt';
      for (const [w, color] of [[0.3, '#e9eef5'], [0.15, '#0f2740']]) {
        g.beginPath();
        g.arc(0, 0.05, 0.68, Math.PI * 1.06, Math.PI * 1.94);
        g.strokeStyle = color;
        g.lineWidth = w;
        g.stroke();
      }
      for (let i = 0; i < 7; i++) {
        const a = Math.PI * (1.12 + i * 0.127);
        dot(Math.cos(a) * 0.68, 0.05 + Math.sin(a) * 0.68, 0.055, i % 3 ? '#4fe3ff' : '#ff74c9');
      }
      dot(0, 0.14, 0.42, tint(c, -0.1));
      g.save();
      g.translate(0, 0.14);
      icon(g, 'Au', 0.3, '#3a2c05');
      g.restore();
      for (const x of [-0.6, 0.6]) box(x - 0.13, 0.42, 0.26, 0.26, '#d9694f', 0.1);
    },
  };

  // ================================================================ ships
  const BANDS = { silver: 0.036, black: 0.066, dark: 0.125, mid: 0.18, edge: 0.205 }; // depth of each step in from the hull's edge

  /** Fill a hull's outline and step inwards from it: silver, black, two shades of the room, then the room. */
  function drawHull(g, model, built, open) {
    const { cells, bonds } = model;
    const pos = cells.map(([q, r]) => at(q, r));
    const edge = (depth, color) => {
      g.strokeStyle = color;
      g.lineWidth = depth * 2;
      g.stroke(built.path);
    };
    g.lineJoin = 'round';
    for (const [i, d] of built.engines) {
      // Three nozzles, tucked under the end of the hull.
      g.save();
      g.translate(...pos[i]);
      g.rotate(d * STEP);
      for (const y of [-0.3, 0, 0.3]) {
        for (const [grow, color] of [[0.035, BLACK], [0, SILVER]]) {
          g.fillStyle = color;
          g.beginPath();
          g.moveTo(-0.55, y - 0.075 - grow);
          g.lineTo(-0.78 - grow, y - 0.12 - grow);
          g.lineTo(-0.78 - grow, y + 0.12 + grow);
          g.lineTo(-0.55, y + 0.075 + grow);
          g.fill();
        }
        g.fillStyle = '#ee7b4d';
        g.fillRect(-0.78, y - 0.105, 0.06, 0.21);
      }
      g.restore();
    }
    g.save();
    g.clip(built.path, 'evenodd');
    pos.forEach(([x, y], i) => {
      const [, , el, turn] = cells[i];
      const { color } = ROOMS[el];
      const empty = el === 'Z';
      g.save();
      hex(g, x, y, 1.01);
      g.clip();
      g.fillStyle = empty ? '#141b27' : !open || el === 'Sp' ? color : el === 'H' ? '#c3cedb' : tint(color, -0.3);
      g.fillRect(x - 1.1, y - 1.1, 2.2, 2.2);
      if (open && !empty && el !== 'Sp') {
        g.translate(x, y);
        g.rotate((turn || 0) * STEP);
        g.strokeStyle = el === 'H' ? '#aeb9c8' : tint(color, -0.4);
        g.lineWidth = 0.014;
        for (let k = -6; k <= 6; k++) {
          seg(g, [k * 0.15, -1], [k * 0.15, 1]);
          g.stroke();
          seg(g, [-1, k * 0.15], [1, k * 0.15]);
          g.stroke();
        }
        g.scale(0.46, 0.46);
        furnish(g, el, color);
      }
      g.restore();
    });
    // Different rooms keep a wall with a doorway; two of the same become one open room.
    for (const [a, b] of bonds) {
      if (cells[a][2] === cells[b][2]) continue;
      const mid = [(pos[a][0] + pos[b][0]) / 2, (pos[a][1] + pos[b][1]) / 2];
      const u = [(pos[b][0] - pos[a][0]) / SQ3, (pos[b][1] - pos[a][1]) / SQ3];
      for (const side of [-1, 1]) {
        for (const [w, color] of [[0.13, BLACK], [0.055, SILVER]]) {
          seg(g, [mid[0] - u[1] * 0.16 * side, mid[1] + u[0] * 0.16 * side], [mid[0] - u[1] * 0.5 * side, mid[1] + u[0] * 0.5 * side]);
          g.lineWidth = w;
          g.strokeStyle = color;
          g.lineCap = 'butt';
          g.stroke();
        }
      }
    }
    edge(BANDS.edge, BLACK);
    pos.forEach(([x, y], i) => {
      const { color } = ROOMS[cells[i][2]];
      g.save();
      hex(g, x, y, 1.01);
      g.clip();
      edge(BANDS.mid, tint(color, -0.34));
      edge(BANDS.dark, tint(color, -0.62));
      g.restore();
    });
    edge(BANDS.black, BLACK);
    edge(BANDS.silver, SILVER);
    g.restore();

    for (const [x, y, kind, i] of built.hubs) {
      if (kind === 'core') {
        // The middle of a full cluster: a lit ring round the centre room.
        disc(g, x, y, 0.66);
        g.strokeStyle = BLACK;
        g.lineWidth = 0.13;
        g.stroke();
        g.strokeStyle = tint(ROOMS[cells[i][2]].color, 0.55);
        g.lineWidth = 0.06;
        g.stroke();
        continue;
      }
      g.save();
      g.translate(x, y);
      for (let k = 0; k < 6; k++) {
        g.rotate(STEP);
        for (const [w, color] of [[0.13, BLACK], [0.07, SILVER]]) {
          seg(g, [0.3, 0], [1.0, 0]);
          g.lineCap = 'butt';
          g.lineWidth = w;
          g.strokeStyle = color;
          g.stroke();
        }
      }
      for (const [k, color] of [[0.42, BLACK], [0.38, SILVER], [0.33, BLACK], [0.27, '#a8842a'], [0.21, '#ffd13d'], [0.09, '#fff6d0']]) {
        disc(g, 0, 0, k);
        g.fillStyle = color;
        g.fill();
      }
      g.restore();
    }
    for (const [x, y, k] of built.domes) {
      if (k <= 0) continue;
      for (const [r, color] of [[0.215, BLACK], [0.185, SILVER], [0.145, '#123044'], [0.115, '#6fd8e6']]) {
        disc(g, x, y, r * k);
        g.fillStyle = color;
        g.fill();
      }
      disc(g, x - 0.035 * k, y - 0.045 * k, 0.03 * k);
      g.fillStyle = '#fff';
      g.fill();
    }
  }

  // Finished pictures, newest last. A ship keeps its picture until it changes or the zoom does.
  const pictures = new Map();
  const PICTURES_MAX = 400;
  function picture(key, w, h, scale, paint) {
    let hit = pictures.get(key);
    if (hit) pictures.delete(key);
    else {
      hit = document.createElement('canvas');
      hit.width = Math.max(1, Math.ceil(w * scale));
      hit.height = Math.max(1, Math.ceil(h * scale));
      const g = hit.getContext('2d');
      g.scale(scale, scale);
      paint(g);
      if (pictures.size >= PICTURES_MAX) pictures.delete(pictures.keys().next().value);
    }
    pictures.set(key, hit);
    return hit;
  }
  const scaleOf = (g) => {
    const m = g.getTransform();
    return Math.min(4, Math.hypot(m.a, m.b));
  };
  const modelKey = (m) => `${m.cells.map((c) => c.join(',')).join(' ')}|${m.bonds.map((b) => b.join('-')).join(' ')}`;

  /**
   * Draw a ship with its first cell at (x, y).
   * size: hex radius in px. open: roofs off. angle: how far the hull is turned (symbols stay upright).
   * grow: links still closing up. stretch: how much the caller has scaled g by, so that a ship
   * growing or shrinking on screen reuses one picture.
   */
  function drawShip(g, model, x, y, size, { open = false, angle = 0, grow = null, stretch = 1 } = {}) {
    const closing = grow && model.bonds.some(([a, b]) => grow.has(linkKey(a, b)));
    const xs = model.cells.map((c) => at(c[0], c[1])[0]);
    const ys = model.cells.map((c) => at(c[0], c[1])[1]);
    const pad = 1.15;
    const [x0, y0] = [Math.min(...xs) - pad, Math.min(...ys) - pad];
    const w = (Math.max(...xs) + pad - x0) * size;
    const h = (Math.max(...ys) + pad - y0) * size;
    const scale = scaleOf(g) / stretch;
    const paint = (c) => {
      const built = shape(model, closing ? grow : null);
      c.save();
      if (!closing) c.translate(-x0 * size, -y0 * size);
      c.scale(size, size);
      c.save();
      c.shadowColor = 'rgba(0,0,0,.75)';
      c.shadowBlur = size * 0.32 * scale;
      c.shadowOffsetY = size * 0.05 * scale;
      c.fillStyle = SILVER;
      c.fill(built.path, 'evenodd');
      c.restore();
      drawHull(c, model, built, open);
      c.restore();
    };
    g.save();
    g.translate(x, y);
    if (angle) g.rotate(angle);
    if (closing) paint(g);
    else {
      const pic = picture(`ship ${size.toFixed(2)} ${scale.toFixed(2)} ${open ? 1 : 0} ${modelKey(model)}`, w, h, scale, paint);
      let dx = x0 * size;
      let dy = y0 * size;
      if (!angle && stretch === 1) {
        // Land on whole pixels so a resting ship is sharp.
        dx = Math.round((x + dx) * scale) / scale - x;
        dy = Math.round((y + dy) * scale) / scale - y;
      }
      g.drawImage(pic, dx, dy, pic.width / scale, pic.height / scale);
    }
    g.restore();
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    model.cells.forEach(([, , el], i) => {
      if (open && el !== 'Sp' && el !== 'Z') return;
      const px = xs[i] * size;
      const py = ys[i] * size;
      drawIcon(g, el, x + px * c - py * s, y + px * s + py * c, size, scale);
    });
  }

  /** A room's symbol, upright, as it sits on the hull. Specialised rooms carry one pip per upgrade level. */
  function drawIcon(g, el, x, y, size, scale) {
    const half = size * 0.42;
    const { color, tier } = ROOMS[el];
    const pips = tier && size >= 15;
    const pic = picture(`icon ${size.toFixed(2)} ${scale.toFixed(2)} ${el}`, half * 2, half * 2, scale, (c) => {
      c.translate(half, half);
      c.save();
      if (pips) c.translate(0, -size * 0.055);
      icon(c, el, size * (pips ? 0.25 : 0.28), el === 'Z' ? color : BLACK, color);
      c.restore();
      if (!pips) return;
      c.fillStyle = BLACK;
      for (let i = 0; i < tier; i++) {
        c.save();
        c.translate((i - (tier - 1) / 2) * size * 0.115, size * 0.315);
        c.rotate(Math.PI / 4);
        c.fillRect(-size * 0.031, -size * 0.031, size * 0.062, size * 0.062);
        c.restore();
      }
    });
    g.drawImage(pic, Math.round((x - half) * scale) / scale, Math.round((y - half) * scale) / scale, pic.width / scale, pic.height / scale);
  }

  /** The ship an output wants, as a gold blueprint: same outline, same rooms, nothing solid. */
  function drawBlueprint(g, model, x, y, size) {
    const { path } = shape(model);
    const gold = '#f3e3b4';
    g.save();
    g.translate(x, y);
    g.scale(size, size);
    const pos = model.cells.map(([q, r]) => at(q, r));
    for (const [k, color] of [[0.95, '#e8cf8c'], [0.905, '#16150f']]) {
      g.fillStyle = color;
      g.strokeStyle = color;
      for (const [px, py] of pos) {
        hex(g, px, py, k);
        g.fill();
      }
      g.lineWidth = k === 0.95 ? 0.86 : 0.77;
      g.lineCap = 'butt';
      for (const [a, b] of model.bonds) {
        seg(g, pos[a], pos[b]);
        g.stroke();
      }
    }
    g.lineJoin = 'round';
    g.fillStyle = '#2a2516';
    g.fill(path, 'evenodd');
    g.strokeStyle = gold;
    g.lineWidth = 0.045;
    g.setLineDash([0.13, 0.085]);
    g.stroke(path);
    g.setLineDash([]);
    for (const [a, b] of model.bonds) {
      const mid = [(pos[a][0] + pos[b][0]) / 2, (pos[a][1] + pos[b][1]) / 2];
      const u = [(pos[b][0] - pos[a][0]) / SQ3, (pos[b][1] - pos[a][1]) / SQ3];
      for (const side of [-1, 1]) {
        seg(g, [mid[0] - u[1] * 0.2 * side, mid[1] + u[0] * 0.2 * side], [mid[0] - u[1] * 0.47 * side, mid[1] + u[0] * 0.47 * side]);
        g.stroke();
      }
    }
    pos.forEach(([px, py], i) => {
      g.save();
      g.translate(px, py);
      disc(g, 0, 0, 0.43);
      g.fillStyle = tint(ROOMS[model.cells[i][2]].color, -0.72);
      g.fill();
      icon(g, model.cells[i][2], 0.27, gold, tint(ROOMS[model.cells[i][2]].color, -0.72));
      g.restore();
    });
    g.restore();
  }

  // ================================================================ table, tools and arms
  /** One flat plate over all the cells of a part. */
  function plate(g, size, pts, layers, { joins = null, neck = 0.7 } = {}) {
    const pairs = joins || (pts.length === 3 ? [[0, 1], [1, 2], [0, 2]] : pts.length === 2 ? [[0, 1]] : []);
    g.lineCap = 'butt';
    g.lineJoin = 'round';
    for (const [k, color] of layers) {
      g.fillStyle = color;
      g.strokeStyle = color;
      g.lineWidth = size * (neck - (layers[0][0] - k) * 1.8);
      for (const [a, b] of pairs) {
        seg(g, pts[a], pts[b]);
        g.stroke();
      }
      if (!joins && pts.length === 3) {
        g.beginPath();
        for (const p of pts) g.lineTo(...p);
        g.fill();
      }
      for (const [x, y] of pts) {
        hex(g, x, y, size * k);
        g.fill();
      }
    }
  }

  /** The one mark that says what a tool does. */
  /** The symbols of a tool. small[i] shrinks the one on cell i. */
  function mark(g, s, type, pts, ink, small = [1, 1, 1]) {
    const [a, b, c] = pts;
    const mid = b && [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const k = s * 0.2 * small[0];
    const line = (...points) => {
      g.beginPath();
      for (const p of points) g.lineTo(...p);
      g.stroke();
    };
    const dot = (p, r, hollow) => {
      disc(g, p[0], p[1], r * small[pts.indexOf(p)]);
      if (hollow) g.stroke();
      else g.fill();
    };
    g.strokeStyle = ink;
    g.fillStyle = ink;
    g.lineWidth = s * 0.085;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    if (type === 'bonder' || type === 'tribonder') {
      line(...pts, ...(c ? [a] : []));
      for (const p of pts) dot(p, s * 0.15);
    } else if (type === 'charger') {
      // Chevrons where the room sits, a bolt where the power cell goes.
      for (const d of [-0.8, 0.8]) line([a[0] - k * 1.2, a[1] + k * (d + 0.55)], [a[0], a[1] + k * (d - 0.55)], [a[0] + k * 1.2, a[1] + k * (d + 0.55)]);
      g.save();
      g.translate(...b);
      icon(g, 'Sp', s * 0.3 * small[1], ink);
      g.restore();
    } else if (type === 'unbonder') {
      const x = s * 0.2;
      line([mid[0] - x, mid[1] - x], [mid[0] + x, mid[1] + x]);
      line([mid[0] + x, mid[1] - x], [mid[0] - x, mid[1] + x]);
      for (const p of pts) dot(p, s * 0.1);
    } else if (type === 'disposal') {
      dot(a, s * 0.36, true);
      line([a[0] - k, a[1] - k], [a[0] + k, a[1] + k]);
      line([a[0] + k, a[1] - k], [a[0] - k, a[1] + k]);
    } else if (type === 'duplicator') {
      // From the finished room (solid) to the empty hull (outline).
      dot(a, s * 0.22);
      dot(b, s * 0.22, true);
      const x = s * 0.2;
      along(g, a, b, (L) => line([L * 0.44, -x * 0.8], [L * 0.57, 0], [L * 0.44, x * 0.8]));
    } else if (type === 'fuser') {
      for (const p of [a, b]) {
        line(p, c);
        dot(p, s * 0.12);
      }
      dot(c, s * 0.24);
    } else if (type === 'neutralizer') {
      dot(a, s * 0.36, true);
      line([a[0] - k, a[1]], [a[0] + k, a[1]]);
    }
  }

  /**
   * Draw tools: [{ type, pts, selected }]. Tools may share cells, so all the plates go down first.
   * Then, on a shared cell, each tool's symbol moves towards the rest of that tool and sits on a
   * badge of its colour, so that none of them is hidden.
   */
  function drawTools(g, size, tools) {
    for (const { type, pts, selected } of tools) {
      const color = TOOLS[type];
      plate(g, size, pts, [[0.92, selected ? '#ffffff' : SILVER], [selected ? 0.86 : 0.885, BLACK]]);
      plate(g, size, pts, [[0.82, color], [0.77, tint(color, selected ? -0.62 : -0.78)]], { neck: 0.58 });
    }
    const spot = ([x, y]) => `${Math.round(x)},${Math.round(y)}`;
    const uses = new Map();
    for (const tool of tools) for (const p of tool.pts) uses.set(spot(p), [...(uses.get(spot(p)) || []), tool]);
    /** Which way a tool lies from one of its cells, as an angle, or null if that is its only cell. */
    const lean = ({ pts }, [x, y]) => {
      const dx = pts.reduce((sum, p) => sum + p[0], 0) / pts.length - x;
      const dy = pts.reduce((sum, p) => sum + p[1], 0) / pts.length - y;
      return Math.hypot(dx, dy) < 1 ? null : Math.atan2(dy, dx);
    };
    /** Where each of the tools on one cell puts its symbol: evenly round it, as near its own side as it can. */
    const places = new Map();
    for (const [key, here] of uses) {
      if (here.length < 2) continue;
      const p = here[0].pts.find((q) => spot(q) === key);
      const want = here.map((t) => lean(t, p));
      const order = here.map((_, n) => n).sort((a, b) => (want[a] === null) - (want[b] === null) || want[a] - want[b]);
      const slot = TAU / here.length;
      const off = (a) => Math.atan2(Math.sin(a), Math.cos(a));
      // Try every turn of the slots and keep the one with the least total error.
      let best = null;
      for (let turn = 0; turn < 36; turn++) {
        for (let from = 0; from < here.length; from++) {
          const angles = order.map((_, n) => (turn / 36) * TAU + slot * (n + from));
          const miss = order.reduce((sum, t, n) => sum + (want[t] === null ? 0 : off(angles[n] - want[t]) ** 2), 0);
          if (!best || miss < best.miss - 1e-6) best = { miss, angles };
        }
      }
      places.set(key, new Map(order.map((t, n) => [here[t], best.angles[n]])));
    }
    for (const tool of tools) {
      const small = [1, 1, 1];
      const shared = [];
      const pts = tool.pts.map((p, i) => {
        const place = places.get(spot(p));
        if (!place) return p;
        const a = place.get(tool);
        small[i] = 0.72;
        shared.push([p[0] + Math.cos(a) * size * 0.4, p[1] + Math.sin(a) * size * 0.4]);
        return shared[shared.length - 1];
      });
      for (const p of shared) {
        for (const [r, col] of [[0.37, BLACK], [0.33, TOOLS[tool.type]], [0.28, tint(TOOLS[tool.type], -0.7)]]) {
          disc(g, p[0], p[1], size * r);
          g.fillStyle = col;
          g.fill();
        }
      }
      mark(g, size, tool.type, pts, '#fff', small);
    }
  }

  function drawInput(g, size, pts, joins) {
    plate(g, size, pts, [[0.93, '#62e6a6'], [0.885, '#0c2a20']], { joins });
    g.strokeStyle = 'rgba(98,230,166,.4)';
    g.lineWidth = size * 0.03;
    for (const [x, y] of pts) {
      hex(g, x, y, size * 0.78);
      g.stroke();
    }
  }

  /** A plain rail: a dark bed, two edges, one centre line and a diamond at every stop. */
  function drawTrack(g, size, pts, loop, selected) {
    const path = () => {
      g.beginPath();
      for (const p of pts) g.lineTo(...p);
      if (loop) g.closePath();
      if (pts.length === 1) g.lineTo(pts[0][0] + 0.01, pts[0][1]);
      g.stroke();
    };
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const [w, color] of [[0.54, BLACK], [0.4, selected ? '#ffffff' : '#8794a5'], [0.33, BLACK], [0.07, SILVER]]) {
      g.lineWidth = size * w;
      g.strokeStyle = color;
      path();
    }
    g.fillStyle = SILVER;
    for (const [x, y] of pts) {
      const k = size * 0.15;
      g.beginPath();
      g.moveTo(x, y - k);
      g.lineTo(x + k, y);
      g.lineTo(x, y + k);
      g.lineTo(x - k, y);
      g.fill();
    }
  }

  const CLAMP = 0.43; // the gripper closes round a room's symbol, so it works on a joined hull too

  /** An arm's booms and base. angle is where its first gripper points; reach is in px. */
  function drawArm(g, size, type, base, angle, reach, color, number, selected) {
    const piston = type === 'piston';
    for (const off of GRIPS[type]) {
      g.save();
      g.translate(...base);
      g.rotate(angle + off * STEP);
      const end = reach - size * CLAMP;
      const line = selected ? '#ffffff' : SILVER;
      const bar = (from, to, h, col) => {
        g.fillStyle = col;
        g.fillRect(from, -h * size, to - from, h * 2 * size);
      };
      if (piston) {
        // A thin rod sliding out of a wide sleeve with a coloured collar.
        const sleeve = Math.min(end * 0.62, size * SQ3 * 0.62);
        bar(0, end, 0.1, BLACK);
        bar(0, end, 0.055, line);
        bar(0, sleeve + size * 0.045, 0.235, BLACK);
        bar(0, sleeve, 0.19, line);
        bar(0, sleeve - size * 0.12, 0.13, BLACK);
        bar(sleeve - size * 0.17, sleeve - size * 0.05, 0.19, color);
      } else {
        const steps = [[0.4, 0.17], [0.7, 0.125], [1, 0.085]];
        for (const [grow, col] of [[0.045, BLACK], [0, line]]) {
          let from = 0;
          for (const [to, h] of steps) {
            bar(from * end, to * end + (to < 1 ? grow * size : 0), h + grow, col);
            from = to;
          }
        }
        bar(0, end, 0.03, color);
      }
      g.restore();
    }
    for (const [k, col] of [[0.58, BLACK], [0.54, selected ? '#ffffff' : SILVER], [0.48, BLACK], [0.44, color], [0.33, BLACK]]) {
      disc(g, base[0], base[1], size * k);
      g.fillStyle = col;
      g.fill();
    }
    label(g, number, base[0], base[1], size * 0.44, '#fff');
  }

  /** A gripper, drawn over the ship: an open clamp that closes when it holds something. */
  function drawClamp(g, size, x, y, angle, holding, color) {
    const gap = holding ? 0.42 : 1.0;
    const back = angle + Math.PI;
    const from = [x + Math.cos(back) * size * CLAMP, y + Math.sin(back) * size * CLAMP];
    const to = [x + Math.cos(back) * size * 0.76, y + Math.sin(back) * size * 0.76];
    g.lineCap = 'round';
    for (const [w, col] of [[0.17, BLACK], [0.1, SILVER], ...(holding ? [[0.05, color]] : [])]) {
      g.strokeStyle = col;
      g.lineWidth = size * w;
      if (holding) {
        seg(g, from, to);
        g.stroke();
      }
      g.beginPath();
      g.arc(x, y, size * CLAMP, angle + gap, angle + TAU - gap);
      g.stroke();
    }
  }

  /** The bare table: calm dark panes with one thin line between them. cells: [[x, y, seed, edge]] on screen. */
  function drawTable(g, size, w, h, cells) {
    g.fillStyle = '#04070c';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < (w * h) / 9000; i++) {
      const t = noise(i + 7.3);
      disc(g, noise(i + 1.7) * w, noise(i + 501) * h, 0.4 + t * t * 0.9);
      g.fillStyle = `rgba(226,236,255,${0.12 + noise(i + 88) * 0.4})`;
      g.fill();
    }
    for (const [k, color] of [[1.17, '#8f9dae'], [1.11, '#0a1019']]) {
      g.fillStyle = color;
      for (const [x, y, , edge] of cells) {
        if (!edge) continue;
        hex(g, x, y, size * k);
        g.fill();
      }
    }
    const tones = ['#121b2a', '#141d2d', '#151d2f', '#121d2b'];
    for (const [x, y, seed] of cells) {
      hex(g, x, y, size * 1.02);
      g.fillStyle = size < 11 ? tones[1] : tones[Math.floor(noise(seed) * 4)];
      g.fill();
    }
    g.strokeStyle = size < 11 ? 'rgba(170,190,214,.17)' : 'rgba(170,190,214,.27)';
    g.lineWidth = Math.max(0.6, size * 0.035);
    g.beginPath();
    // Each pane draws three of its sides; the rest belong to its neighbours, or to the rim.
    for (const [x, y, , edge] of cells) {
      for (let i = 0; i < (edge ? 6 : 3); i++) {
        g.moveTo(x + size * Math.cos(STEP * i - STEP / 2), y + size * Math.sin(STEP * i - STEP / 2));
        g.lineTo(x + size * Math.cos(STEP * (i + 1) - STEP / 2), y + size * Math.sin(STEP * (i + 1) - STEP / 2));
      }
    }
    g.stroke();
  }

  /** Rays bursting from a cell, for a tool doing its job. t runs 0..1. */
  function drawBurst(g, size, x, y, t) {
    g.save();
    g.globalAlpha *= 1 - t;
    g.fillStyle = '#fff';
    const r = size * 0.78;
    const R = size * (0.92 + t * 0.6);
    for (let i = 0; i < 12; i++) {
      const a = (TAU / 12) * i;
      g.beginPath();
      g.moveTo(x + Math.cos(a - 0.05) * r, y + Math.sin(a - 0.05) * r);
      g.lineTo(x + Math.cos(a) * R, y + Math.sin(a) * R);
      g.lineTo(x + Math.cos(a + 0.05) * r, y + Math.sin(a + 0.05) * r);
      g.fill();
    }
    g.restore();
  }

  // ================================================================ pictures for the menus
  /** A puzzle piece ({ atoms, bonds }) as a model. */
  const modelOf = (piece) => ({ cells: piece.atoms.map(([q, r, el]) => [q, r, el, 0]), bonds: piece.bonds });

  /** Draw a piece as large as fits in a box, centred. */
  function fitShip(g, piece, x, y, w, h, { max = 60, open = null, blueprint = false } = {}) {
    const pts = piece.atoms.map(([q, r]) => at(q, r));
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const bw = Math.max(...xs) - Math.min(...xs) + 1.9;
    const bh = Math.max(...ys) - Math.min(...ys) + 1.9;
    const size = Math.min(w / bw, h / bh, max);
    const ox = x + w / 2 - ((Math.max(...xs) + Math.min(...xs)) / 2) * size;
    const oy = y + h / 2 - ((Math.max(...ys) + Math.min(...ys)) / 2) * size;
    if (blueprint) drawBlueprint(g, modelOf(piece), ox, oy, size);
    else drawShip(g, modelOf(piece), ox, oy, size, { open: open === null ? size >= 44 : open });
    return size;
  }

  /** A canvas w by h css px, sharp on dense screens, painted once. */
  function still(w, h, className, paint) {
    const c = document.createElement('canvas');
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    c.className = className;
    c.width = Math.round(w * ratio);
    c.height = Math.round(h * ratio);
    c.style.width = `${w}px`;
    c.style.height = `${h}px`;
    const g = c.getContext('2d');
    g.scale(ratio, ratio);
    paint(g);
    return c;
  }

  const partIcons = new Map();
  /** The picture on a part's button, as a CSS image. */
  function partIcon(type, w, h) {
    if (!partIcons.has(type)) {
      const c = still(w * 2, h * 2, '', (g) => {
        g.scale(2, 2);
        if (type === 'track') return drawTrack(g, 15, [[5, h / 2], [w - 5, h / 2]], false, false);
        if (GRIPS[type]) {
          const wide = GRIPS[type].length > 1;
          const base = [wide ? w / 2 : 8, h / 2];
          const size = wide ? 9 : 13;
          const reach = wide ? 9.5 : w - 15;
          const spots = GRIPS[type].map((off) => [base[0] + Math.cos(off * STEP) * reach, base[1] + Math.sin(off * STEP) * reach, off * STEP]);
          drawArm(g, size, type, base, 0, reach, ARM_COLORS[0], '', false);
          for (const [x, y, a] of spots) drawClamp(g, size, x, y, a, false, ARM_COLORS[0]);
          return undefined;
        }
        const n = { bonder: 2, unbonder: 2, duplicator: 2, charger: 2, tribonder: 3, fuser: 3 }[type] || 1;
        const cells = [[0, 0], [1, 0], [0, 1]].slice(0, n).map(([q, r]) => at(q, r));
        const size = n === 1 ? h / 2.05 : n === 2 ? Math.min(w / 3.6, h / 2) : h / 3.45;
        const mx = (Math.max(...cells.map((p) => p[0])) + Math.min(...cells.map((p) => p[0]))) / 2;
        const my = (Math.max(...cells.map((p) => p[1])) + Math.min(...cells.map((p) => p[1]))) / 2;
        const pts = cells.map(([x, y]) => [w / 2 + (x - mx) * size, h / 2 + (y - my) * size]);
        plate(g, size, pts, [[0.96, TOOLS[type]], [0.84, tint(TOOLS[type], -0.78)]]);
        g.save();
        mark(g, size * 1.15, type, pts, '#fff');
        g.restore();
        return undefined;
      });
      partIcons.set(type, `url(${c.toDataURL()})`);
    }
    return partIcons.get(type);
  }

  /** A room's symbol on its colour, for legends. */
  const roomChip = (el, px) => still(px, px, 'aw-chip', (g) => drawShip(g, { cells: [[0, 0, el, 0]], bonds: [] }, px / 2, px / 2, px / 1.75));

  return {
    ROOMS, TOOLS, ARM_COLORS, SILVER, BLACK, FONT, DIRS,
    at, tint, noise, hex, disc, label, shape, linkKey, modelOf,
    drawShip, drawBlueprint, drawTools, drawInput, drawTrack, drawArm, drawClamp, drawTable, drawBurst,
    fitShip, still, partIcon, roomChip,
    get cached() {
      return pictures.size;
    },
  };
})();
