// Last Light: small line icons for weapons and systems, drawn on a 24 by 24 grid. "f" parts are filled.
(function (G) {
  'use strict';
  const star = (cx, cy, r, n, k = 0.6) =>
    `${Array.from({ length: n * 2 }, (_, i) => {
      const a = (i / n) * Math.PI;
      const q = i % 2 ? r * k : r;
      return `${i ? 'L' : 'M'}${(cx + Math.sin(a) * q).toFixed(1)} ${(cy - Math.cos(a) * q).toFixed(1)}`;
    }).join('')}Z`;
  const ring = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`;
  const ICONS = {
    rivet: { d: 'M3 9h9v6H3zM12 10.5h4M12 13.5h4M6 15v4h3v-4', f: ring(20, 12, 1.8) },
    saws: { d: ring(12, 12, 9), f: star(12, 3.5, 3.4, 7) + star(5, 16.5, 3.4, 7) + star(19, 16.5, 3.4, 7) },
    coolant: { d: 'M12 2v20M3.4 7l17.2 10M3.4 17L20.6 7M9 3.5l3 3 3-3M9 20.5l3-3 3 3', f: '' },
    coil: { d: '', f: 'M14 1L5 13.5h5.5L8 23l11-13.5h-6.5z' },
    thermite: { d: 'M14 6l2-3 3 1M9 21c-4 0-6.5-3-6.5-6.500S5.500 8 9 8s6.500 3 6.500 6.500S13 21 9 21z', f: star(20, 4, 3, 6) },
    cutter: { d: 'M4 4c8 0 15 7 15 16', f: 'M4 4c5 3 9 8 9 15 3-1 6 0 6 1C19 11 12 4 4 4z' },
    ricochet: { d: 'M2 21L10 4l7 13 5-8', f: star(10, 5, 4.4, 8) },
    fence: { d: 'M4 3v18M20 3v18M4 8h16M4 12h16M4 16h16', f: 'M2.500 2h3v3h-3zM18.500 2h3v3h-3z' },
    seekers: { d: 'M3 20c3-1 4-3 4-6M11 21c0-3 2-4 2-7M19 20c-2-2-1-4 0-6', f: 'M7 6l3 7H4zM13 4l3 8h-6zM19 7l2.500 6h-5z' },
    harpoon: { d: 'M2 22L16 8M2 22c4 0 5-3 3-5', f: 'M22 2l-3 10-3.500-3.500L12 5z' },
    flood: { d: 'M3 9h5v6H3z', f: 'M9 10L22 3v18L9 14z' },
    sonar: { d: 'M6 18a8.500 8.500 0 0 1 12 0M3 14.500a13 13 0 0 1 18 0M9 21a4 4 0 0 1 6 0', f: ring(12, 6, 3) },
    mine: { d: 'M12 1v4M12 19v4M1 12h4M19 12h4M4 4l3 3M20 4l-3 3M4 20l3-3M20 20l-3-3', f: ring(12, 12, 5) },
    deflector: { d: 'M12 2l9 3v7c0 5-4 8-9 10-5-2-9-5-9-10V5z', f: 'M12 5l6 2v5c0 3.500-2.500 5.500-6 7z' },
    power: { d: ring(12, 12, 9), f: 'M12 5l4 7h-3v6l-5-8h4z' },
    cycle: { d: 'M20 12a8 8 0 1 1-3-6.200M17 1.500V6h-4.500', f: 'M11 7h2v6h-2zM11 11h6v2h-6z' },
    reach: { d: ring(12, 12, 4), f: 'M12 1l3 4H9zM12 23l3-4H9zM1 12l4-3v6zM23 12l-4-3v6z' },
    boots: { d: 'M2 21h19', f: 'M7 3h6v9l7 3v4H7z' },
    hull: { d: 'M3 4h18v16H3zM3 12h18M9 4v8M15 12v8', f: '' },
    repair: { d: '', f: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6z' },
    magnet: { d: 'M5 3v9a7 7 0 0 0 14 0V3', f: 'M3 2h5v5H3zM16 2h5v5h-5z' },
    armour: { d: 'M12 2l9 3v7c0 5-4 8-9 10-5-2-9-5-9-10V5zM8 12l3 3 5-6', f: '' },
    cell: { d: 'M5 6h14v15H5z', f: 'M9 2h6v4H9zM8 12h8v6H8z' },
    dash: { d: 'M2 7h7M1 12h8M2 17h7', f: 'M11 4l11 8-11 8 3-8z' },
    heal: { d: ring(12, 12, 10), f: 'M10 6h4v4h4v4h-4v4h-4v-4H6v-4h4z' },
  };

  /** An <svg> for a weapon, system or fusion. A fusion shows both of its halves. */
  function icon(id, fusions) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const add = (k, transform) => {
      const g = document.createElementNS(NS, 'g');
      if (transform) g.setAttribute('transform', transform);
      for (const [d, filled] of [
        [ICONS[k].d, false],
        [ICONS[k].f, true],
      ]) {
        if (!d) continue;
        const path = document.createElementNS(NS, 'path');
        path.setAttribute('d', d);
        path.setAttribute('class', filled ? 'lt-i-fill' : 'lt-i-line');
        g.append(path);
      }
      svg.append(g);
    };
    if (ICONS[id]) add(id);
    else if (fusions[id]) {
      add(fusions[id].from[0], 'translate(-0.5 -0.5) scale(0.62)');
      add(fusions[id].from[1], 'translate(9.6 9.6) scale(0.62)');
    }
    return svg;
  }
  G.LastLightIcons = { icon, ICONS };
})(window);
