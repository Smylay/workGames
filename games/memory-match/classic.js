// Memory Match, Classic look: how the game looked before Night Garden. Kept as it was; see night.js for
// the look that is worked on.
WorkGames.memoryMatch = WorkGames.memoryMatch || {};
WorkGames.memoryMatch.classic = function classic() {
  'use strict';
  // 12 original icons (24×24 viewBox).
  const ICONS = {
    star: ['#ffd60a', '<path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9z"/>'],
    heart: ['#ff4d6d', '<path d="M12 21s-7.6-4.6-9.6-9.4C.9 8 3.2 4 7 4c2.1 0 3.6 1.2 5 3 1.4-1.8 2.9-3 5-3 3.8 0 6.1 4 4.6 7.6C19.6 16.4 12 21 12 21z"/>'],
    moon: ['#6c63ff', '<path d="M20.5 14.5A9 9 0 0 1 9.5 3.5a9 9 0 1 0 11 11z"/>'],
    bolt: ['#ffb703', '<path d="M13.5 2L4 14h7l-1.5 8L19 10h-7z"/>'],
    gem: ['#4cc9f0', '<path d="M7 3h10l4 6-9 12L3 9z"/><path d="M3 9h18M12 21L8.5 9 12 3l3.5 6z" fill="none" stroke="#0b3a4a" stroke-width="1" opacity=".5"/>'],
    drop: ['#3a86ff', '<path d="M12 2.5c3.6 5 7 8.4 7 12a7 7 0 0 1-14 0c0-3.6 3.4-7 7-12z"/>'],
    leaf: ['#52b788', '<path d="M20.5 3.5C9.5 3.5 4 8.5 4 15.5c0 1.6.3 3 .9 4.2C6.5 14 10.5 10.5 16 8.5c-5 3-8.5 7.2-9.6 12.4 1 .4 2.1.6 3.1.6 7 0 11-6 11-18z"/>'],
    sun: ['#ff9e00', '<circle cx="12" cy="12" r="5"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M4.6 19.4l2.1-2.1M17.3 6.7l2.1-2.1" stroke="#ff9e00" stroke-width="2.2" stroke-linecap="round"/>'],
    note: ['#f72585', '<path d="M9 18.2a3.2 3.2 0 1 1-2-3V5.2L20 3v12.2a3.2 3.2 0 1 1-2-3V7.5l-9 1.6z"/>'],
    crown: ['#d4a017', '<path d="M3 17.5L2 7l5.5 4.5L12 4l4.5 7.5L22 7l-1 10.5z"/><rect x="3" y="19" width="18" height="2.5" rx="1"/>'],
    cloud: ['#64748b', '<path d="M7 19a5 5 0 0 1-.7-9.95A6.2 6.2 0 0 1 18.2 8.6 5.2 5.2 0 0 1 17.5 19z"/>'],
    flame: ['#ff6b35', '<path d="M12 2c1.2 4.2 6.5 6.4 6.5 12.3a6.5 6.5 0 0 1-13 0c0-3.2 1.6-5.4 3.3-7 .3 2.2 1.3 3.5 2.8 3.9C11 8 10.8 5 12 2z"/>'],
  };

  function iconSvg(id) {
    const [color, body] = ICONS[id];
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('fill', color);
    svg.innerHTML = body;
    return svg;
  }

  return {
    face: iconSvg,
    name: (id) => id,
    on() {},
    remove() {},
  };
};
