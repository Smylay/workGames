// Daily Grind, Classic look: a white mug on brown and little line icons, the way the game looked before
// Chalkboard. It reads the game through G and changes nothing in it.
WorkGames.dailyGrind = WorkGames.dailyGrind || {};
WorkGames.dailyGrind.classic = function classic(G) {
  'use strict';
  const { h, fxLayer } = G;
  let dice = 5; // its own, so the game's stay the same in both looks
  const random = () => (dice = (dice * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 20; i++) random();
  const ICON_PATHS = {
    intern: '<circle cx="12" cy="7" r="3.5"/><path d="M5 21v-3a7 7 0 0 1 14 0v3"/><path d="M12 13v4"/><rect x="10.3" y="16" width="3.4" height="2.6" rx=".6" fill="currentColor"/>',
    drip: '<rect x="5" y="3" width="14" height="6" rx="1.5"/><path d="M7 9v8M17 9v12M7 21h10"/><path d="M9 13h6l-1 6h-4z" fill="currentColor"/>',
    barista: '<circle cx="12" cy="6.5" r="3.5"/><path d="M5 21v-3a7 7 0 0 1 14 0v3"/><path d="M9 13h6v8H9z" fill="currentColor" opacity=".6"/>',
    espresso: '<rect x="4" y="3" width="16" height="7" rx="1.5"/><path d="M8 10v3M16 10v3M5 21h14"/><path d="M9 15h6l-.7 4H9.7z" fill="currentColor"/>',
    cafe: '<path d="M3 10l2-6h14l2 6"/><path d="M3 10c0 1.7 1.3 3 3 3s3-1.3 3-3c0 1.7 1.3 3 3 3s3-1.3 3-3c0 1.7 1.3 3 3 3s3-1.3 3-3"/><path d="M5 13v8h14v-8M10 21v-5h4v5"/>',
    roastery: '<path d="M3 21V11l6 3V11l6 3V5h4v16z"/><path d="M15 3c1 0 1-1 2-1"/>',
    farm: '<path d="M12 21v-9"/><path d="M12 12c0-4 3-6 7-6 0 4-3 6-7 6z" fill="currentColor" opacity=".7"/><path d="M12 15c0-3-2-5-6-5 0 3 2 5 6 5z" fill="currentColor" opacity=".5"/><path d="M4 21h16"/>',
    ship: '<path d="M3 15h18l-3 5H6z"/><path d="M7 15V9h10v6M10 9V5h4v4"/><path d="M2 21c2 0 2-1 4-1s2 1 4 1 2-1 4-1 2 1 4 1 2-1 4-1"/>',
    exchange: '<path d="M3 20h18"/><path d="M4 16l5-5 4 3 7-8"/><path d="M15 6h5v5"/>',
    lab: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3"/><path d="M7.5 15h9" /><circle cx="10" cy="18" r="1" fill="currentColor"/><circle cx="14" cy="17" r=".8" fill="currentColor"/>',
    click: '<path d="M9 3v8M5.5 5.5l2 2M3 9h3" /><path d="M10 10l9 4-4 1.5L13.5 20z" fill="currentColor"/>',
    bean: '<ellipse cx="12" cy="12" rx="6" ry="8.5" transform="rotate(30 12 12)" fill="currentColor" opacity=".85"/><path d="M8.5 6.5c3 3 0 8 4.5 11" stroke="#1a0f08" stroke-width="1.6"/>',
    golden: '<ellipse cx="12" cy="12" rx="6" ry="8.5" transform="rotate(30 12 12)" fill="currentColor"/><path d="M8.5 6.5c3 3 0 8 4.5 11" stroke="#6b4a00" stroke-width="1.6"/><path d="M19 3l.6 1.6L21 5l-1.4.6L19 7l-.6-1.4L17 5l1.4-.4z" fill="#fff"/>',
  };
  G.cup.innerHTML = `
    <svg viewBox="0 0 200 200" aria-hidden="true">
      <defs>
        <linearGradient id="dgMug" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#f4f1ec"/><stop offset=".55" stop-color="#ffffff"/><stop offset="1" stop-color="#d8d2c8"/></linearGradient>
        <radialGradient id="dgCoffee" cx="50%" cy="40%" r="60%"><stop offset="0" stop-color="#8a5a33"/><stop offset="1" stop-color="#3b2210"/></radialGradient>
      </defs>
      <g class="dg-steam" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="6" stroke-linecap="round">
        <path d="M78 52c-10-12 10-18 0-32"/><path d="M100 48c-10-12 10-18 0-32"/><path d="M122 52c-10-12 10-18 0-32"/>
      </g>
      <path d="M150 92h10a22 22 0 0 1 0 44h-12" fill="none" stroke="#e9e4dc" stroke-width="13"/>
      <path d="M44 72h112l-10 92a14 14 0 0 1-14 12H68a14 14 0 0 1-14-12z" fill="url(#dgMug)"/>
      <ellipse cx="100" cy="72" rx="56" ry="13" fill="#e2dcd2"/>
      <ellipse cx="100" cy="74" rx="49" ry="9" fill="url(#dgCoffee)"/>
      <path d="M88 72c6-4 18-4 24 0-6 3-18 3-24 0z" fill="#c9a27a" opacity=".8"/>
      <path d="M62 104h76" stroke="#e50914" stroke-width="8"/>
    </svg>`;

  /** A number floats up from where the cup was clicked, and a bean drops. */
  function brew({ at, text }) {
    const rect = fxLayer.getBoundingClientRect();
    const x = at ? at.x : rect.width / 2 + (random() - 0.5) * 60;
    const y = at ? at.y : rect.height / 2;
    const number = h('span', { class: 'dg-float', style: `left:${x}px;top:${y}px` }, text);
    fxLayer.append(number);
    setTimeout(() => number.remove(), 900);
    if (fxLayer.childElementCount < 40) {
      const bean = h('span', { class: 'dg-bean', style: `left:${x}px;top:${y}px;--dx:${(random() - 0.5) * 160}px;--rot:${random() * 720 - 360}deg` });
      fxLayer.append(bean);
      setTimeout(() => bean.remove(), 800);
    }
  }

  return {
    icon(el, id) {
      el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[id]}</svg>`;
    },
    on(name, data) {
      if (name === 'brew') brew(data);
    },
    remove() {
      G.cup.replaceChildren();
      fxLayer.replaceChildren();
    },
  };
};
