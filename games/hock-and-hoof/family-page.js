// Hock and Hoof: families on screen. Choosing a pair, naming a foal, who lives in the field, and the coat book. The rules
// are in family.js. Adds its parts to the yard's page (yard-page.js) instead of being called by it.
//
//   HockAndHoof.FamilyPage(G, page)
//   HockAndHoof.coatPicture(genes, { age, wide, blank })   // a small flat picture of a horse with this coat, as an <svg>
(function () {
  'use strict';
  const H = (window.HockAndHoof = window.HockAndHoof || {});
  let made = 0; // every picture needs names of its own for its shades

  /** A horse on paper: the outline of the model, in the colours the painter would use. blank: only the outline. */
  H.coatPicture = (genes, { age = 9, wide = 84, blank = false, label = '' } = {}) => {
    const { box, body, mane, tail } = H.OUTLINE;
    const n = `hh-c${++made}`;
    const el = document.createElement('span');
    el.className = `hh-coat${blank ? ' is-blank' : ''}`;
    const [, , W, T] = box.split(' ').map(Number);
    const ink = 'stroke="#2b2320" stroke-width="5" stroke-linejoin="round"';
    let inside = '';
    let c = null;
    if (!blank) {
      c = window.HorseCoats.look(genes, age);
      const rnd = H.dice(Math.round(c.seed * 9999) + 7);
      const spots = (many, r, fill, a) => Array.from({ length: many }, () => `<circle cx="${(70 + rnd() * 330).toFixed(0)}" cy="${(50 + rnd() * 210).toFixed(0)}" r="${(r * (0.6 + rnd() * 0.8)).toFixed(1)}" fill="${fill}" opacity="${a}"/>`).join('');
      const legs = [[284, 0], [313, 1], [88, 2], [118, 3]]; // where each hoof is, and whose white it wears
      inside = `<rect width="${W}" height="${T}" fill="url(#${n}a)"/><rect width="${W}" height="${T}" fill="url(#${n}b)" opacity="${Math.min(1, c.k + 0.1).toFixed(2)}"/>`;
      if (c.dun) inside += `<path d="M66 124Q110 104 170 118T262 116T338 96T372 40" fill="none" stroke="${c.points}" stroke-width="9" opacity=".75"/>`;
      if (c.dapple) inside += spots(46, 9, c.light, (0.55 * c.dapple).toFixed(2));
      if (c.roan) inside += spots(330, 3, '#f3ece2', 0.62);
      if (c.patch) inside += `<g fill="#f7f1e6"><path d="M150 70q46 20 40 74t26 66-30 60-62-30 4-70-18-60z"/><path d="M300 60q44 14 40 60t-34 46-26-40z"/><path d="M60 110q26 10 20 52t-30 40-18-60z"/><rect x="0" y="276" width="${W}" height="110"/></g>`;
      else inside += legs.map(([x, i]) => (c.legs[i] ? `<rect x="${x - 26}" y="${(356 - c.legs[i] * 78).toFixed(0)}" width="52" height="${(c.legs[i] * 78).toFixed(0)}" fill="#f7f1e6"/>` : '')).join('');
      if (c.blaze > 0.3) inside += '<path d="M402 42l40 74-12 6-38-70z" fill="#f7f1e6"/>';
      else if (c.star) inside += '<circle cx="404" cy="58" r="9" fill="#f7f1e6"/>';
    }
    const [skin, hair] = blank ? ['none', 'none'] : [`url(#${n}a)`, c.mane];
    el.innerHTML = `<svg viewBox="-4 -2 ${W + 8} ${T + 4}" width="${wide}" height="${Math.round((wide * T) / W)}" ${label ? `role="img"` : 'aria-hidden="true"'}><defs>${blank ? '' : `<linearGradient id="${n}a" gradientUnits="userSpaceOnUse" x1="0" y1="70" x2="0" y2="262"><stop offset="0" stop-color="${c.deep}"/><stop offset=".45" stop-color="${c.base}"/><stop offset="1" stop-color="${c.light}"/></linearGradient><linearGradient id="${n}b" gradientUnits="userSpaceOnUse" x1="0" y1="232" x2="0" y2="306"><stop offset="0" stop-color="${c.points}" stop-opacity="0"/><stop offset="1" stop-color="${c.points}"/></linearGradient>`}<clipPath id="${n}c"><path d="${body}"/></clipPath></defs><path d="${tail}" fill="${hair}" ${ink}/><path d="${body}" fill="${skin}"/><g clip-path="url(#${n}c)">${inside}</g><path d="${body}" fill="none" ${ink}/><path d="${mane}" fill="${hair}" ${ink} stroke-width="3"/></svg>`;
    if (label) el.firstChild.setAttribute('aria-label', label);
    return el;
  };

  H.FamilyPage = (G, page) => {
    const { h, overlay } = G;
    const { Yard, Family } = H;
    const Coats = window.HorseCoats;
    const pct = (v) => (v < 0.01 ? 'under 1%' : `${Math.round(v * 100)}%`);
    const TALENT = { jump: 'Jump', pace: 'Speed', bold: 'Courage' };
    const days = (n) => (n === 1 ? 'tomorrow' : `in ${n} days`);
    const colour = (x) => Coats.name(x.genes, x.visiting ? x.years : Yard.ageOf(x, page.yard.day));

    // ================================================================ choosing a pair
    let [mare, sire] = [null, null];
    function pairs(m = null) {
      const { yard } = page;
      const mares = Family.mares(yard);
      const sires = [...Family.sires(yard), ...Family.visitors(yard)];
      if (m) mare = m;
      if (!mares.includes(mare)) mare = mares.find((x) => !Family.whyNot(yard, x)) || mares[0];
      if (!mare) return overlay.show({ title: 'Breeding', text: 'There is no mare in the yard who is old enough. One will turn up: ask at the next show with a stall free.', buttons: [{ label: 'Back', primary: true, onClick: page.draw }] });
      sire = sires.find((s) => sire && s.id === sire.id) || sires.find((s) => !Family.whyNot(yard, mare, s)) || sires[0];
      page.who = mare;
      page.extra = sire;
      page.stage();
      const why = Family.whyNot(yard, mare, sire);
      const row = (list, on, pick) => h('div', { class: 'hh-stalls' }, list.map((x) => h('button', { type: 'button', class: `hh-stall${x.visiting ? ' is-out' : ''}`, 'aria-pressed': String(x === on), onclick: () => (pick(x), pairs()) }, x.name)));
      const odds = Family.odds(mare, sire);
      const hopes = Family.hopes(mare, sire);
      const shown = odds.length > 6 ? odds.slice(0, 5) : odds;
      const rest = odds.slice(shown.length);
      const seen = document.activeElement && document.activeElement.textContent;
      overlay.show({
        content: h(
          'div',
          { class: 'hh-yard hh-breed' },
          h('h2', { class: 'kit-title' }, 'Breeding'),
          h('p', { class: 'hh-label' }, 'Mare'),
          row(mares, mare, (x) => (mare = x)),
          h('p', { class: 'hh-label' }, 'Stallion ', h('span', {}, 'Dashed: visiting until the next show')),
          row(sires, sire, (x) => (sire = x)),
          h('p', { class: 'hh-about' }, `${colour(mare)} mare and ${colour(sire).toLowerCase()} stallion. The foal could be:`),
          h('ul', { class: 'hh-odds' }, shown.map((o) => h('li', {}, H.coatPicture(o.genes, { wide: 58 }), h('b', {}, pct(o.chance)), h('span', {}, o.name, !(page.yard.book || {})[o.page] && h('em', {}, 'not bred yet')))), rest.length > 0 && h('li', { class: 'is-rest' }, h('b', {}, pct(rest.reduce((a, o) => a + o.chance, 0))), h('span', {}, `one of ${rest.length} others`))),
          h('div', { class: 'hh-stats is-born' }, Family.TALENTS.map((k) => {
            const [a, b] = hopes[k];
            return h('div', { class: 'hh-stat' }, h('span', {}, TALENT[k]), h('div', { class: 'hh-bar', title: `${mare.name} ${Math.round(mare.talent[k] * 100)}, ${sire.name} ${Math.round(sire.talent[k] * 100)}` }, h('i', { class: 'is-hope', style: `left: ${a * 100}%; width: ${(b - a) * 100}%` }), h('u', { style: `left: ${mare.talent[k] * 100}%` }), h('u', { style: `left: ${sire.talent[k] * 100}%` })), h('b', {}, `${Math.round(a * 100)}-${Math.round(b * 100)}`));
          })),
          h('p', { class: 'hh-soft' }, why ? `${why}.` : `The foal comes in ${Family.CARRY} days. ${mare.name} rests for the last three before it and the first two after.`),
        ),
        buttons: [
          ...(why ? [] : [{ label: `Breed ${mare.name}`, primary: true, onClick: () => (Family.pair(yard, mare, sire), page.save(), G.sound.mark(9), done()) }]),
          { label: 'Back', primary: !!why, onClick: () => page.open(mare.id) },
        ],
      });
      const back = seen && [...overlay.el.querySelectorAll('.hh-stall')].find((b) => b.textContent === seen);
      if (back) back.focus({ preventScroll: true });
      return undefined;
    }
    const done = () => {
      overlay.show({ title: `${mare.name} is in foal`, text: `To ${sire.name}. The foal is due ${days(mare.foal.due - page.yard.day)}, in the night.`, buttons: [{ label: 'Back to the yard', primary: true, onClick: () => page.open(mare.id) }] });
    };

    // ================================================================ a foal
    page.FIRST.push(() => {
      const { yard } = page;
      const id = (yard.newborn || []).find((x) => page.find(x));
      if (!id) return false;
      const foal = page.find(id);
      const dam = page.find(foal.from.dam.id);
      page.who = foal;
      page.stage();
      page.tellDay();
      const name = h('input', { class: 'hh-name', type: 'text', maxlength: '12', value: foal.name, 'aria-label': 'Name', autocomplete: 'off', spellcheck: 'false' });
      let n = yard.names;
      const keep = () => {
        foal.name = name.value.replace(/\s+/g, ' ').trim() || foal.name;
        for (const p of Object.values(yard.book)) if (p.id === foal.id) p.name = foal.name;
        yard.newborn = yard.newborn.filter((x) => x !== id);
        if (!yard.newborn.length) delete yard.newborn;
        page.save();
        page.open(foal.id);
      };
      name.addEventListener('keydown', (e) => e.key === 'Enter' && keep());
      const pg = Coats.page(foal.genes);
      const first = yard.book[pg] && yard.book[pg].id === foal.id;
      overlay.show({
        title: foal.sex === 'f' ? 'A filly' : 'A colt',
        text: `${dam ? dam.name : foal.from.dam.name} had her foal in the night. ${Coats.describe(foal.genes, 0.1)}.`,
        content: h(
          'div',
          { class: 'hh-sheet' },
          first && h('p', { class: 'hh-news' }, `The first ${Family.PAGES.find((p) => p.id === pg).name.toLowerCase()} foal bred here. It goes in the coat book.`),
          born(foal),
          h('label', { class: 'hh-naming' }, h('span', {}, 'Name'), name),
          h('button', { type: 'button', class: 'hh-link', onclick: () => ((name.value = Yard.nameFor(yard, ++n)), name.focus()) }, 'Think of another'),
        ),
        buttons: [{ label: 'Welcome to the yard', primary: true, onClick: keep }],
      });
      return true;
    });
    /** What a horse was born with, as bars. */
    const born = (x) => h('div', { class: 'hh-stats is-born' }, Family.TALENTS.map((k) => page.stat(TALENT[k], x.talent[k])));

    // ================================================================ the yard and the field
    page.PANELS.push((x, s) => (s === 'foal' || s === 'youngster') && h('div', {}, h('div', { class: 'hh-stats is-born' }, page.stat('Trust', x.trust)), born(x)));
    page.LINKS.push((x, s) => {
      const { yard } = page;
      const links = [];
      const go = (f) => () => (f(yard, x), page.save(), page.open(x.id));
      if (s === 'out' && Family.free(yard)) links.push([`Bring ${x.name} in to a stall`, go(Family.bringIn)]);
      if (x.sex === 'f' && Yard.ageOf(x, yard.day) >= Yard.GROWN && !x.foal) links.push([`Find ${x.name} a match`, () => pairs(x)]);
      if (s === 'working' && !Yard.isShow(yard.day) && !Family.whyKeep(yard, x)) links.push([`Turn ${x.name} out to the field`, go(Family.turnOut)]);
      if (s !== 'working' && !Family.whyStay(yard, x)) links.push([`Find ${x.name} a new home`, () => home(x)]);
      return links;
    });
    function home(x) {
      overlay.show({
        title: `A new home for ${x.name}?`,
        text: `Somebody kind will take ${x.name} tomorrow, for good. That leaves more room in the field. Any page ${x.name} has in the coat book stays there.`,
        buttons: [
          { label: `Say goodbye to ${x.name}`, primary: true, onClick: () => (Family.letGo(page.yard, x), page.save(), page.open()) },
          { label: 'Keep it', onClick: page.draw },
        ],
      });
    }
    // a horse looking for a home stands behind the empty stall
    page.empty = () => {
      const { looking } = page.yard;
      return looking && Family.free(page.yard) ? { name: looking.name, go: () => meet(looking) } : null;
    };
    function meet(x) {
      page.who = x;
      page.stage();
      overlay.show({
        title: x.name,
        text: `${colour(x)} ${Yard.sexOf(x, page.yard.day)}, ${Yard.ageText(x, page.yard.day)}. ${x.name} needs a home, and you have a stall free.`,
        content: h('div', { class: 'hh-sheet' }, h('div', { class: 'hh-stats is-born' }, page.stat('Schooling', x.schooling), ...Family.TALENTS.map((k) => page.stat(TALENT[k], x.talent[k])))),
        buttons: [
          { label: `Take ${x.name} in`, primary: true, onClick: () => (Family.takeIn(page.yard), page.save(), page.open(x.id)) },
          { label: 'Not now', onClick: () => page.open() },
        ],
      });
    }
    Object.assign(page.NEWS, {
      born: () => null, // told by the naming
      waiting: (x) => `${x.name} is ${Yard.GROWN} and ready to ride, but there is no stall free. Turn another horse out, or retire one, to make room.`,
      looking: (x, n) => `${n.name} is looking for a home, and you have a stall free.`,
      arrived: (x) => `${x.name} has come to live here, so you have somebody to ride.`,
    });

    // ================================================================ the coat book
    function book(back = page.draw) {
      const got = page.yard.book || {};
      const n = Family.PAGES.filter((p) => got[p.id]).length;
      const about = h('p', { class: 'hh-page', 'aria-live': 'polite' }, n ? 'Pick a page to read it.' : 'Every colour you breed gets a page here. Pick one to read how it comes about.');
      const tell = (p) => () => {
        about.replaceChildren(h('strong', {}, `${p.name}.`), ` ${p.how}`, got[p.id] ? h('em', {}, `First bred here: ${got[p.id].name}, day ${got[p.id].day}.`) : '');
      };
      overlay.show({
        title: 'Coat book',
        text: `${n} of ${Family.PAGES.length} colours bred here.`,
        content: h('div', { class: 'hh-sheet' }, h('div', { class: 'hh-coats' }, Family.PAGES.map((p) => h('button', { type: 'button', class: got[p.id] ? '' : 'is-blank', onclick: tell(p) }, H.coatPicture(got[p.id] && got[p.id].genes, { wide: 66, blank: !got[p.id] }), h('span', {}, p.name)))), about),
        buttons: [{ label: 'Back', primary: true, onClick: back }],
      });
    }
    page.MORE.push(['Breeding', 'Pick a pair and see what the foal could be', () => pairs()], ['Coat book', 'Every colour bred here', () => book()]);
    Object.assign(page, { pairs, book });
  };
})();
