// Boomtown's printed matter, as SVG markup for the page: the logo, firework packets, badges and the shopkeeper.
(function (WG) {
  'use strict';
  const B = (WG.boomtown = WG.boomtown || {});
  const { P, PIP_PATHS, ellipse, face, pattern, svg } = B.art;

  const flat = (shapes) => shapes.map(([d, c]) => `<path d='${d}' fill='${c}'/>`).join('');
  const patternSvg = (suit, w, h) => flat(pattern(suit, w, h));
  const dataUrl = (markup) => `url("data:image/svg+xml,${encodeURIComponent(markup).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29')}")`;

  const pip = (suit, size, color = 'currentColor') => `<svg class="bt-pip" width="${size}" height="${size}" viewBox="-17 -17 34 34" aria-hidden="true"><path d="${PIP_PATHS[suit]}" fill="${color}"/></svg>`;

  /** The strip of half circles that edges every panel. */
  const band = () =>
    dataUrl(
      `<svg xmlns='http://www.w3.org/2000/svg' width='96' height='16'><path d='M0 0H96V16H0z' fill='${P.cream}'/><path d='M0 16A12 12 0 0 1 24 16z' fill='${P.red}'/><path d='M24 0A12 12 0 0 0 48 0z' fill='${P.teal}'/><path d='M48 16A12 12 0 0 1 72 16z' fill='${P.orange}'/><path d='M72 0A12 12 0 0 0 96 0z' fill='${P.navy}'/></svg>`,
    );
  /** The strip of pattern along the foot of a playing card. */
  const cardFoot = (suit) => `<svg class="bt-card__foot" viewBox="0 0 92 34" preserveAspectRatio="none" aria-hidden="true">${patternSvg(suit, 92, 34)}</svg>`;

  // How each fitting's packet looks: [wrapper, label, pattern (suit number), eyes, mouth, shadow].
  const PACKETS = {
    powder: [P.red, P.cream, 1, 'wide', 'grin', P.mustard],
    duo: [P.teal, P.pink, 0, 'joy', 'smile', P.red],
    cheers: [P.orange, P.mint, 2, 'joy', 'laugh', P.teal],
    colour: [P.pine, P.mustard, 3, 'pie', 'laugh', P.orange],
    ladder: [P.navy, P.sky, 3, 'pie', 'smile', P.red],
    kick: [P.maroon, P.orange, 1, 'mean', 'grit', P.mustard],
    last: [P.orange, P.mustard, 1, 'mean', 'grin', P.red],
    over: [P.red, P.pink, 2, 'squeeze', 'puff', P.sky],
    ringer: [P.navy, P.pink, 3, 'joy', 'laugh', P.mustard],
    furnace: [P.maroon, P.red, 1, 'mean', 'laugh', P.orange],
    coal: [P.ink, P.cream, 0, 'half', 'smile', P.teal],
    match: [P.teal, P.orange, 0, 'half', 'flat', P.maroon],
    count: [P.pine, P.mint, 0, 'dizzy', 'oh', P.teal],
    stripe: [P.red, P.white, 3, 'pie', 'smile', P.navy],
    neighbours: [P.green, P.mint, 2, 'joy', 'grin', P.mustard],
    seasons: [P.sky, P.mustard, 0, 'pie', 'grin', P.red],
    short: [P.orange, P.red, 2, 'wide', 'scream', P.navy],
    opening: [P.maroon, P.pink, 1, 'pie', 'laugh', P.mustard],
    finale: [P.navy, P.orange, 1, 'joy', 'scream', P.red],
    gossip: [P.teal, P.cream, 3, 'wide', 'oh', P.orange],
    encore: [P.red, P.mustard, 2, 'half', 'grin', P.teal],
    crescendo: [P.pine, P.orange, 2, 'wide', 'laugh', P.mint],
    faces: [P.pink, P.cream, 1, 'wide', 'smile', P.red],
    small: [P.cream, P.sky, 3, 'half', 'oh', P.teal],
    hat: [P.green, P.mustard, 0, 'pie', 'grin', P.orange],
    again: [P.sky, P.mint, 3, 'dizzy', 'flat', P.mustard],
    spare: [P.orange, P.teal, 2, 'pie', 'smile', P.maroon],
  };

  /** A firework packet with a face on its label and the fuse already lit. */
  function packet(id) {
    const [wrapper, label, suit, eye, mouth] = PACKETS[id];
    const nose = label === P.red ? P.cream : P.red;
    return (
      `<svg viewBox="0 0 250 190" aria-hidden="true"><defs><clipPath id="bt-pack-${id}"><path d="M34 26H216V182H34z"/></clipPath></defs><g clip-path="url(#bt-pack-${id})">` +
      `<g transform="translate(34 26) scale(1.02)">${patternSvg(suit, 182, 54)}</g><path d="M34 80H216V182H34z" fill="${wrapper}"/><g transform="translate(34 136) scale(1.02)">${patternSvg(suit, 182, 46)}</g>` +
      `<circle cx="125" cy="104" r="62" fill="${P.ink}"/><circle cx="125" cy="104" r="57" fill="${label}"/><g transform="translate(125 101) scale(.6)">${svg(face({ skin: label, eye, mouth, nose }))}</g></g>` +
      `<path d="M34 26H216V182H34z" fill="none" stroke="${P.ink}" stroke-width="6"/><path d="M125 26C125 10 142 18 148 9" fill="none" stroke="${P.ink}" stroke-width="5" stroke-linecap="round"/>` +
      `<path d="M150 8l11 -3M150 8l7 8M150 8l0 -7" stroke="${P.orange}" stroke-width="4" stroke-linecap="round"/></svg>`
    );
  }
  const shadowOf = (id) => PACKETS[id][5];

  /** The round badge that stands for a fitting once it is on the rocket. */
  function badge(id, words) {
    const [, label, , , , ring] = PACKETS[id];
    const size = words.length > 3 ? 14 : words.length > 2 ? 17 : 20;
    return `<svg class="bt-badge" viewBox="0 0 50 50" aria-hidden="true"><circle cx="25" cy="25" r="25" fill="${ring}"/><circle cx="25" cy="25" r="20.5" fill="${P.cream}"/><circle cx="25" cy="25" r="17.5" fill="${label === P.red || label === P.teal ? P.mustard : label}"/><text x="25" y="25.5" text-anchor="middle" dominant-baseline="central" font-size="${size}" fill="${P.ink}">${words}</text></svg>`;
  }

  /** The shopkeeper. mood: calm, glad or no. */
  function shopkeeper(mood) {
    const look = { calm: { eye: 'half', mouth: 'smile' }, glad: { eye: 'joy', mouth: 'laugh' }, no: { eye: 'mean', mouth: 'grit' } }[mood];
    return (
      `<svg viewBox="0 0 220 152" role="img" aria-label="The shopkeeper"><path d="M36 70a17 17 0 1 0 -2 34M184 70a17 17 0 1 1 2 34" fill="${P.mustard}" stroke="${P.ink}" stroke-width="6"/>` +
      `<path d="M34 40H186V160H34z" fill="${P.mustard}" stroke="${P.ink}" stroke-width="6"/><path d="M24 44H196L176 22H44z" fill="${P.red}" stroke="${P.ink}" stroke-width="5" stroke-linejoin="round"/>` +
      `<path d="M60 22L70 2H150L160 22z" fill="${P.cream}" stroke="${P.ink}" stroke-width="5"/><g transform="translate(110 88) scale(.6)">${svg(face({ skin: P.mustard, nose: P.red, ...look }))}</g></svg>`
    );
  }

  /** The wordmark. Its two round Os are eyes that follow the pointer, over a mouth laughing its head off. */
  function logo() {
    const letters = [
      ['M0 0H54A34 34 0 0 1 72 60A36 36 0 0 1 56 130H0z', P.red, 0, 0],
      ['M0 130V0H34L74 58L114 0H148V130H110V66L74 112L38 66V130z', P.teal, 352, 0],
      ['M0 0H112V38H75V130H37V38H0z', P.mustard, -6, 152],
      ['M0 0H36L50 70L70 18H86L106 70L120 0H156L128 130H96L78 84L60 130H28z', P.orange, 318, 152],
      ['M0 130V0H36L72 58V0H108V130H76L36 70V130z', P.sky, 478, 152],
    ];
    const eyes = [150, 284];
    const mouth = 'M116 160Q217 190 318 160Q334 288 217 290Q100 288 116 160z';
    const outline = (d) => `<path d="${d}" fill="${P.ink}" stroke="${P.ink}" stroke-width="22" stroke-linejoin="round"/>`;
    const each = (draw) => letters.map(([d, c, x, y]) => `<g transform="translate(${x} ${y})">${draw(d, c)}</g>`).join('');
    const backing = each(outline) + eyes.map((x) => outline(ellipse(x, 65, 64, 66))).join('') + outline(mouth);
    return (
      `<svg class="bt-logo" viewBox="-22 -16 660 330" role="img" aria-label="Boomtown"><g transform="translate(9 9)">${backing}</g>${backing}${each((d, c) => `<path d="${d}" fill="${c}"/>`)}` +
      `<path d="M30 28H48A14 14 0 0 1 48 52H30zM30 78H50A14 14 0 0 1 50 104H30z" fill="${P.ink}"/>` +
      eyes.map((x) => `<path d="${ellipse(x, 65, 64, 66)}" fill="${P.white}"/><g class="bt-logo__pupil"><path d="${ellipse(x, 72, 33, 42)}" fill="${P.ink}"/><path d="M${x} 72L${x + 32} 38L${x + 37} 74z" fill="${P.white}"/></g>`).join('') +
      `<path d="${mouth}" fill="${P.red}"/><path d="M136 183Q217 207 298 183Q306 272 217 273Q128 272 136 183z" fill="${P.maroon}" stroke="${P.ink}" stroke-width="6"/>` +
      `<path d="M137 186Q217 210 297 186L295 208Q217 230 139 208z" fill="${P.white}" stroke="${P.ink}" stroke-width="5"/><path d="M164 258Q190 232 217 246Q244 232 270 258Q244 271 217 270Q190 271 164 258z" fill="${P.pink}"/></svg>`
    );
  }

  /** One rocket on the score panel: lit, or grey once it has gone. */
  const rocketIcon = (left) => {
    const [a, b] = left ? [P.red, P.cream] : ['#26345e', '#33426f'];
    return `<svg width="24" height="22" viewBox="0 0 24 22" aria-hidden="true"><path d="M12 1L23 17H1z" fill="${a}"/><path d="M12 1L16 17H8z" fill="${b}"/><path d="M1 17H23V21H1z" fill="${a}"/></svg>`;
  };

  /** Shop wallpaper and the striped awning along the top. */
  const wallpaper = () => {
    const targets = [[0, 290], [160, 290], [80, 145], [0, 0], [160, 0]].map(([x, y]) => `<circle cx='${x}' cy='${y}' r='110'/><circle cx='${x}' cy='${y}' r='62'/>`);
    return dataUrl(`<svg xmlns='http://www.w3.org/2000/svg' width='160' height='290'><g fill='none' stroke='#0d666b' stroke-width='26'>${targets.join('')}</g></svg>`);
  };
  const awning = () =>
    dataUrl(
      `<svg xmlns='http://www.w3.org/2000/svg' width='160' height='62'><g stroke='${P.ink}' stroke-width='4'><path d='M0 -4h80v22a40 40 0 0 1 -80 0z' fill='${P.red}'/><path d='M80 -4h80v22a40 40 0 0 1 -80 0z' fill='${P.cream}'/></g></svg>`,
    );

  /**
   * The print filter: paper fibre, worn ink and loose brush marks, as a tile to blend over the whole game.
   * Returns a promise of a blob URL (revoke it when done), or null if the browser can't make one.
   */
  function paperTile() {
    const n = 640;
    const c = B.art.newCanvas(n, n);
    const g = c.getContext('2d');
    const image = g.createImageData(n, n);
    const R = B.art.seeded(9);
    for (let i = 0; i < n * n; i++) {
      const [x, y] = [i % n, (i / n) | 0];
      const v = 128 + (R() - 0.5) * 58 + Math.sin((x * Math.PI * 2 * 92) / n + Math.sin((y * Math.PI * 2 * 5) / n) * 4) * 5;
      image.data.set([v + 3, v, v - 5, 255], i * 4);
    }
    g.putImageData(image, 0, 0);
    for (let i = 0; i < 210; i++) {
      const length = 60 + R() * 200;
      const light = R() < 0.5;
      const [px, py, angle] = [R() * n, R() * n, -0.5 + R() * 0.35];
      const hairs = Array.from({ length: 5 }, (_, k) => [R() * 30, k * 4 + R() * 3, 1 + R() * 2.4]);
      const alpha = 0.03 + R() * 0.05;
      // Drawn again off each edge, so the tile repeats without a seam.
      for (const dx of [0, -n]) {
        for (const dy of [0, n]) {
          g.save();
          g.translate(px + dx, py + dy);
          g.rotate(angle);
          g.globalAlpha = alpha;
          g.fillStyle = light ? '#fff' : '#000';
          for (const [hx, hy, thick] of hairs) g.fillRect(hx, hy, length, thick);
          g.restore();
        }
      }
    }
    for (let i = 0; i < 210; i++) {
      g.globalAlpha = 0.25 + R() * 0.5;
      g.fillStyle = R() < 0.6 ? '#f5e9cf' : '#1a1426';
      g.fillRect(R() * n, R() * n, 0.8 + R() * 2.2, 0.8 + R() * 1.6);
    }
    return new Promise((resolve) => c.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : null)));
  }

  B.labels = { pip, band, cardFoot, packet, shadowOf, badge, shopkeeper, logo, rocketIcon, wallpaper, awning, paperTile };
})(window.WorkGames);
