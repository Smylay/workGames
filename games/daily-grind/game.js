// Daily Grind: an idle coffee empire. Click the cup to brew, hire help, buy upgrades, and
// keep brewing while you're away. Progress is saved automatically.
WorkGames.registerGame('daily-grind', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await kit.css('games/daily-grind/style.css');

    // ================================================================ content
    const GROWTH = 1.15; // each extra producer costs 15% more
    const OFFLINE_RATE = 0.5; // share of production earned while away
    const OFFLINE_CAP = 8 * 3600; // seconds
    const PRODUCERS = [
      { id: 'intern', name: 'Intern', cost: 10, cps: 0.1, info: 'Runs to the coffee machine. Mostly.' },
      { id: 'drip', name: 'Drip Machine', cost: 90, cps: 0.9, info: 'Slow, steady, reliable.' },
      { id: 'barista', name: 'Barista', cost: 900, cps: 7, info: 'Knows everyone’s order by heart.' },
      { id: 'espresso', name: 'Espresso Bar', cost: 9500, cps: 40, info: 'Pressure makes perfect.' },
      { id: 'cafe', name: 'Corner Café', cost: 105000, cps: 220, info: 'Comfy chairs and a queue out the door.' },
      { id: 'roastery', name: 'Roastery', cost: 1.2e6, cps: 1300, info: 'Roasts beans by the tonne.' },
      { id: 'farm', name: 'Bean Farm', cost: 1.5e7, cps: 7000, info: 'Hillsides of coffee plants.' },
      { id: 'ship', name: 'Cargo Ship', cost: 2.2e8, cps: 40000, info: 'Carries beans across the oceans.' },
      { id: 'exchange', name: 'Bean Exchange', cost: 3.6e9, cps: 230000, info: 'Trades coffee futures around the clock.' },
      { id: 'lab', name: 'Caffeine Lab', cost: 6e10, cps: 1.4e6, info: 'Brewing at the molecular level.' },
    ];
    const TIER_AT = [1, 10, 25, 50, 100];
    const TIER_COST = [10, 60, 400, 4000, 40000];
    const TIER_NAMES = {
      intern: ['Name Badges', 'Onboarding Day', 'Free Snacks', 'Mentorship', 'Return Offer'],
      drip: ['Paper Filters', 'Hot Plate', 'Twin Carafes', 'Timer Brew', 'Thermal Jugs'],
      barista: ['Aprons', 'Latte Art', 'Milk Frother', 'Speed Pouring', 'Champion Barista'],
      espresso: ['Double Shots', 'Pro Tamper', 'Dual Boiler', 'Pressure Profiling', 'Triple Group Head'],
      cafe: ['Comfy Chairs', 'Free Wi-Fi', 'Loyalty Cards', 'Drive-Through', 'Franchise'],
      roastery: ['Bigger Drums', 'Cooling Trays', 'Roast Profiles', 'Smoke Scrubbers', 'Continuous Roaster'],
      farm: ['Shade Trees', 'Drip Irrigation', 'Hand Picking', 'Terraces', 'Heirloom Beans'],
      ship: ['Bigger Hold', 'Tailwinds', 'Container Cranes', 'Fast Lanes', 'Mega Freighter'],
      exchange: ['Bean Futures', 'Trading Floor', 'Algorithms', 'Bull Market', 'Global Index'],
      lab: ['Caffeine Assay', 'Molecule Tuning', 'Quantum Steep', 'Time-Dilated Brew', 'Infinite Refill'],
    };
    const UPGRADES = [];
    for (const p of PRODUCERS) {
      TIER_AT.forEach((at, tier) => {
        UPGRADES.push({
          id: `${p.id}-${tier}`,
          name: TIER_NAMES[p.id][tier],
          cost: p.cost * TIER_COST[tier],
          tier,
          icon: p.id,
          info: `${p.name}s are twice as productive.`,
          unlocked: (s) => (s.owned[p.id] || 0) >= at,
          apply: (m) => (m.producer[p.id] *= 2),
        });
      });
    }
    [
      ['grip', 'Strong Grip', 100, 'Clicking brews twice as much.', (m) => (m.click *= 2)],
      ['hands', 'Two Hands', 500, 'Clicking brews twice as much again.', (m) => (m.click *= 2)],
      ['reflex', 'Caffeine Reflexes', 1e4, 'Each click also brews 1% of your cups per second.', (m) => (m.clickCps += 0.01)],
      ['memory', 'Muscle Memory', 1e6, 'Each click brews another 1% of cups per second.', (m) => (m.clickCps += 0.01)],
      ['wrist', 'Barista Wrist', 1e8, 'Each click brews another 2% of cups per second.', (m) => (m.clickCps += 0.02)],
      ['spoon', 'Golden Spoon', 1e10, 'Each click brews another 3% of cups per second.', (m) => (m.clickCps += 0.03)],
    ].forEach(([id, name, cost, info, apply], i) =>
      UPGRADES.push({ id, name, cost, tier: i % 5, icon: 'click', info, unlocked: (s) => s.total >= cost * 0.4, apply }),
    );
    [
      ['blend', 'Arabica Blend', 2e4],
      ['origin', 'Single Origin', 2e6],
      ['grade', 'Specialty Grade', 2e8],
      ['excellence', 'Cup of Excellence', 2e10],
      ['legend', 'Legendary Roast', 2e12],
    ].forEach(([id, name, cost], i) =>
      UPGRADES.push({ id, name, cost, tier: i, icon: 'bean', info: 'All production +15%.', unlocked: (s) => s.total >= cost * 0.4, apply: (m) => (m.global *= 1.15) }),
    );
    [['lucky', 'Lucky Beans', 7.5e4, 'Golden beans appear twice as often.'], ['charm', 'Bean Charm', 7.5e7, 'Golden bean effects last 50% longer.']].forEach(([id, name, cost, info], i) =>
      UPGRADES.push({
        id,
        name,
        cost,
        tier: i + 2,
        icon: 'golden',
        info,
        unlocked: (s) => s.goldenClicks >= (i === 0 ? 1 : 5),
        apply: (m) => (id === 'lucky' ? (m.goldenRate *= 2) : (m.goldenTime *= 1.5)),
      }),
    );
    const UPGRADE_BY_ID = new Map(UPGRADES.map((u) => [u.id, u]));

    // ================================================================ state
    const fresh = () => ({ cups: 0, total: 0, clicks: 0, goldenClicks: 0, owned: {}, upgrades: [], saved: Date.now(), started: Date.now() });
    let s = { ...fresh(), ...storage.get('save', {}) };
    let mods = null;
    let buffs = []; // { kind, mul, left, label }
    let buyAmount = storage.get('buyAmount', 1);
    let goldenTimer = 0;
    let golden = null;

    function computeMods() {
      const m = { click: 1, clickCps: 0, global: 1, producer: {}, goldenRate: 1, goldenTime: 1 };
      for (const p of PRODUCERS) m.producer[p.id] = 1;
      for (const id of s.upgrades) UPGRADE_BY_ID.get(id)?.apply(m);
      mods = m;
    }
    const producerCps = (p) => (s.owned[p.id] || 0) * p.cps * mods.producer[p.id] * mods.global;
    const baseCps = () => PRODUCERS.reduce((sum, p) => sum + producerCps(p), 0);
    const buffMul = (kind) => buffs.filter((b) => b.kind === kind).reduce((m, b) => m * b.mul, 1);
    const cps = () => baseCps() * buffMul('production');
    const clickValue = () => (mods.click + baseCps() * mods.clickCps) * buffMul('click');

    function priceFor(p, n) {
      const owned = s.owned[p.id] || 0;
      return Math.ceil((p.cost * Math.pow(GROWTH, owned) * (Math.pow(GROWTH, n) - 1)) / (GROWTH - 1));
    }

    // ================================================================ formatting
    const NAMES = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion', 'quintillion', 'sextillion', 'septillion', 'octillion'];
    const SHORT = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc'];
    function fmt(n, short = false) {
      if (!Number.isFinite(n)) return '∞';
      if (n < 1000) return n < 10 && n % 1 ? n.toFixed(1) : Math.floor(n).toLocaleString('en-US');
      if (n < 1e6 && !short) return Math.floor(n).toLocaleString('en-US');
      const tier = Math.min(NAMES.length - 1, Math.floor(Math.log10(n) / 3));
      const v = n / Math.pow(10, tier * 3);
      return short ? `${v.toFixed(v < 10 ? 2 : v < 100 ? 1 : 0)}${SHORT[tier]}` : `${v.toFixed(3)} ${NAMES[tier]}`;
    }
    function fmtDuration(sec) {
      const hrs = Math.floor(sec / 3600);
      const min = Math.floor((sec % 3600) / 60);
      return hrs ? `${hrs}h ${min}m` : `${min}m`;
    }

    // ================================================================ icons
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
    const iconSvg = (id) => {
      const span = h('span', { class: 'dg-icon' });
      span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[id]}</svg>`;
      return span;
    };

    // ================================================================ DOM
    const countEl = h('div', { class: 'dg-count' });
    const rateEl = h('div', { class: 'dg-rate' });
    const cup = h('button', { class: 'dg-cup', type: 'button', 'aria-label': 'Brew a cup' });
    cup.innerHTML = `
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
    const fxLayer = h('div', { class: 'dg-fx', 'aria-hidden': 'true' });
    const buffsEl = h('div', { class: 'dg-buffs' });
    const statsEl = h('div', { class: 'dg-stats' });
    const left = h('section', { class: 'dg-left' }, countEl, rateEl, h('div', { class: 'dg-cupwrap' }, cup, fxLayer), buffsEl, statsEl);

    const amountButtons = [1, 10, 100].map((n) =>
      h('button', { class: 'dg-amount', type: 'button', 'aria-pressed': String(buyAmount === n), onclick: () => setBuyAmount(n) }, `×${n}`),
    );
    const upgradesEl = h('div', { class: 'dg-upgrades', 'aria-label': 'Upgrades' });
    const upgradesEmpty = h('p', { class: 'dg-empty' }, 'Upgrades appear here as your business grows.');
    const producerEls = PRODUCERS.map((p) => {
      const name = h('span', { class: 'dg-prod__name' });
      const price = h('span', { class: 'dg-prod__price' });
      const owned = h('span', { class: 'dg-prod__owned' });
      const rate = h('span', { class: 'dg-prod__rate' });
      const btn = h(
        'button',
        { class: 'dg-prod', type: 'button', onclick: () => buyProducer(p) },
        iconSvg(p.id),
        h('span', { class: 'dg-prod__text' }, name, price),
        h('span', { class: 'dg-prod__right' }, owned, rate),
      );
      return { p, btn, name, price, owned, rate };
    });
    const store = h(
      'section',
      { class: 'dg-store' },
      h('div', { class: 'dg-store__head' }, h('h2', {}, 'Store'), h('div', { class: 'dg-amounts', role: 'group', 'aria-label': 'Buy amount' }, amountButtons)),
      h('h3', { class: 'dg-sub' }, 'Upgrades'),
      upgradesEl,
      upgradesEmpty,
      h('h3', { class: 'dg-sub' }, 'Team & equipment'),
      h('div', { class: 'dg-producers' }, producerEls.map((e) => e.btn)),
    );
    const app = h('div', { class: 'dg' }, left, store);
    root.append(app);
    app.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) e.preventDefault(); // keep keyboard focus off clicked buttons
    });
    const overlay = kit.overlay(root);

    // ================================================================ actions
    function brew(event) {
      const value = clickValue();
      s.cups += value;
      s.total += value;
      s.clicks += 1;
      cup.classList.remove('is-pressed');
      void cup.offsetWidth;
      cup.classList.add('is-pressed');
      const rect = fxLayer.getBoundingClientRect();
      const x = event && event.clientX ? event.clientX - rect.left : rect.width / 2 + (Math.random() - 0.5) * 60;
      const y = event && event.clientY ? event.clientY - rect.top : rect.height / 2;
      const text = h('span', { class: 'dg-float', style: `left:${x}px;top:${y}px` }, `+${fmt(value, true)}`);
      fxLayer.append(text);
      setTimeout(() => text.remove(), 900);
      if (fxLayer.childElementCount < 40) {
        const bean = h('span', { class: 'dg-bean', style: `left:${x}px;top:${y}px;--dx:${(Math.random() - 0.5) * 160}px;--rot:${Math.random() * 720 - 360}deg` });
        fxLayer.append(bean);
        setTimeout(() => bean.remove(), 800);
      }
      render(true);
    }
    cup.addEventListener('click', brew, { signal });

    function buyProducer(p) {
      const n = buyAmount;
      const price = priceFor(p, n);
      if (s.cups < price) return;
      s.cups -= price;
      s.owned[p.id] = (s.owned[p.id] || 0) + n;
      render(true);
    }

    function buyUpgrade(u) {
      if (s.upgrades.includes(u.id) || s.cups < u.cost) return;
      s.cups -= u.cost;
      s.upgrades.push(u.id);
      computeMods();
      kit.toast(root, `${u.name}: ${u.info}`, 1800);
      render(true);
    }

    function setBuyAmount(n) {
      buyAmount = n;
      storage.set('buyAmount', n);
      amountButtons.forEach((b, i) => b.setAttribute('aria-pressed', String([1, 10, 100][i] === n)));
      render(true);
    }

    // ---------------------------------------------------------------- golden beans
    function scheduleGolden() {
      goldenTimer = (70 + Math.random() * 100) / mods.goldenRate;
    }

    function spawnGolden() {
      const btn = h('button', { class: 'dg-golden', type: 'button', 'aria-label': 'Golden bean! Click it.' }, iconSvg('golden'));
      btn.style.left = `${10 + Math.random() * 80}%`;
      btn.style.top = `${15 + Math.random() * 70}%`;
      btn.addEventListener('click', () => catchGolden(), { signal });
      app.append(btn);
      golden = { el: btn, left: 13 };
    }

    function catchGolden() {
      if (!golden) return;
      golden.el.remove();
      golden = null;
      s.goldenClicks += 1;
      const roll = Math.random();
      const time = mods.goldenTime;
      if (roll < 0.5) {
        const gain = Math.min(s.cups * 0.15, Math.max(baseCps(), 1) * 900) + 13;
        s.cups += gain;
        s.total += gain;
        kit.toast(root, `Lucky brew! +${fmt(gain)} cups`, 2200);
      } else if (roll < 0.85) {
        buffs.push({ kind: 'production', mul: 5, left: 45 * time, total: 45 * time, label: 'Coffee rush ×5' });
        kit.toast(root, 'Coffee rush! Production ×5', 2200);
      } else {
        buffs.push({ kind: 'click', mul: 25, left: 12 * time, total: 12 * time, label: 'Click frenzy ×25' });
        kit.toast(root, 'Click frenzy! Clicks ×25', 2200);
      }
      scheduleGolden();
      render(true);
    }

    // ================================================================ rendering
    let storeTimer = 0;
    function render(full = false) {
      countEl.textContent = `${fmt(s.cups)} ${Math.floor(s.cups) === 1 ? 'cup' : 'cups'}`;
      rateEl.textContent = `${fmt(cps())} per second`;
      if (!full) return;

      buffsEl.replaceChildren(
        ...buffs.map((b) => h('span', { class: `dg-buff dg-buff--${b.kind}` }, b.label, h('span', { class: 'dg-buff__time' }, `${Math.ceil(b.left)}s`))),
      );
      statsEl.textContent = `Brewed all-time: ${fmt(s.total)} · Clicks: ${s.clicks.toLocaleString('en-US')} · Each click: ${fmt(clickValue())}`;

      // Producers: reveal one step ahead of what you can afford.
      let revealNext = true;
      for (const e of producerEls) {
        const owned = s.owned[e.p.id] || 0;
        const known = owned > 0 || s.total >= e.p.cost * 0.6;
        const visible = known || revealNext;
        if (!known) revealNext = false;
        e.btn.hidden = !visible;
        const price = priceFor(e.p, buyAmount);
        e.name.textContent = known ? e.p.name : '???';
        e.price.textContent = `${fmt(price, true)}${buyAmount > 1 ? ` for ${buyAmount}` : ''}`;
        e.owned.textContent = owned ? owned : '';
        e.rate.textContent = owned ? `${fmt(producerCps(e.p), true)}/s` : known ? `+${fmt(e.p.cps * mods.producer[e.p.id] * mods.global, true)}/s each` : '';
        e.btn.title = known ? `${e.p.name}: ${e.p.info}` : 'Keep brewing to discover this.';
        e.btn.classList.toggle('is-locked', !known);
        e.btn.classList.toggle('is-poor', s.cups < price);
      }

      // Upgrades available now, cheapest first.
      const available = UPGRADES.filter((u) => !s.upgrades.includes(u.id) && u.unlocked(s)).sort((a, b) => a.cost - b.cost);
      upgradesEmpty.hidden = available.length > 0;
      const current = [...upgradesEl.children].map((c) => c.dataset.id).join(',');
      if (current !== available.map((u) => u.id).join(',')) {
        upgradesEl.replaceChildren(
          ...available.map((u) => {
            const btn = h('button', { class: `dg-upgrade dg-upgrade--t${u.tier}`, type: 'button', 'data-id': u.id, onclick: () => buyUpgrade(u) }, iconSvg(u.icon));
            return btn;
          }),
        );
      }
      for (const btn of upgradesEl.children) {
        const u = UPGRADE_BY_ID.get(btn.dataset.id);
        btn.classList.toggle('is-poor', s.cups < u.cost);
        btn.title = `${u.name} (${fmt(u.cost, true)}): ${u.info}`;
        btn.setAttribute('aria-label', btn.title);
      }
    }

    // ================================================================ persistence
    function save() {
      s.saved = Date.now();
      storage.set('save', s);
    }

    function resetGame() {
      s = fresh();
      buffs = [];
      computeMods();
      save();
      render(true);
      overlay.hide();
    }

    // ================================================================ loop & input
    let saveTimer = 0;
    kit.loop(signal, (dt) => {
      const gained = cps() * dt;
      s.cups += gained;
      s.total += gained;
      for (const b of buffs) b.left -= dt;
      const before = buffs.length;
      buffs = buffs.filter((b) => b.left > 0);
      if (golden) {
        golden.left -= dt;
        golden.el.classList.toggle('is-fading', golden.left < 3);
        if (golden.left <= 0) {
          golden.el.remove();
          golden = null;
          scheduleGolden();
        }
      } else {
        goldenTimer -= dt;
        if (goldenTimer <= 0) spawnGolden();
      }
      storeTimer -= dt;
      if (storeTimer <= 0 || before !== buffs.length) {
        storeTimer = 0.25;
        render(true);
      } else render(false);
      saveTimer += dt;
      if (saveTimer > 5) {
        saveTimer = 0;
        save();
      }
    }).start();

    kit.keyboard(signal, (event) => {
      if (event.code === 'Escape') {
        if (overlay.visible) return overlay.hide();
        overlay.show({
          title: 'Daily Grind',
          text: 'Your progress is saved automatically, and your team keeps brewing (at half speed, up to 8 hours) while you’re away.',
          stats: [
            ['Cups', fmt(s.cups, true)],
            ['Per second', fmt(cps(), true)],
            ['Playing for', fmtDuration((Date.now() - s.started) / 1000)],
          ],
          buttons: [
            { label: 'Keep brewing', primary: true, onClick: () => overlay.hide() },
            {
              label: 'Start over',
              onClick: () =>
                overlay.show({
                  title: 'Start over?',
                  text: 'This wipes all your cups, team and upgrades. It can’t be undone.',
                  buttons: [
                    { label: 'Cancel', primary: true, onClick: () => overlay.hide() },
                    { label: 'Wipe and start over', onClick: resetGame },
                  ],
                }),
            },
            { label: 'Menu', onClick: exit },
          ],
        });
      } else if ((event.code === 'Space' || event.code === 'Enter') && !overlay.visible) {
        if (!event.repeat) brew(null);
      }
    });

    // ================================================================ start
    computeMods();
    scheduleGolden();
    const away = Math.min(OFFLINE_CAP, Math.max(0, (Date.now() - (s.saved || Date.now())) / 1000));
    const offline = baseCps() * away * OFFLINE_RATE;
    if (away > 60 && offline >= 1) {
      s.cups += offline;
      s.total += offline;
      overlay.show({
        kicker: 'Welcome back',
        title: `+${fmt(offline)} cups`,
        text: `While you were away (${fmtDuration(away)}), your team kept brewing.`,
        buttons: [{ label: 'Back to work', primary: true, onClick: () => overlay.hide() }],
      });
    } else if (s.total === 0) {
      overlay.show({
        title: 'Daily Grind',
        text: 'Click the cup (or press Space) to brew coffee. Spend cups on interns, machines and cafés that brew for you, then on upgrades. Catch the golden beans!',
        buttons: [
          { label: 'Start brewing', primary: true, onClick: () => overlay.hide() },
          { label: 'Menu', onClick: exit },
        ],
      });
    }
    render(true);

    if (/[?&]debug\b/.test(location.search)) {
      window.__dailyGrind = { get s() { return s; }, cps, clickValue, spawnGolden, catchGolden, get golden() { return golden; }, save };
    }
    return () => {
      save();
      if (window.__dailyGrind) delete window.__dailyGrind;
    };
  },
});
