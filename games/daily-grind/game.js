// Daily Grind: an idle coffee empire. Click the cup to brew, hire help, buy upgrades, and
// keep brewing while you're away. Progress is saved automatically.
//
// This file is the rules, the controls, the shop and the menus, and draws nothing. chalkboard.js and
// chalkboard.css draw the main look, with the doodles in doodles.js; classic.js and classic.css draw how the
// game looked before that. Look in the menus swaps one for the other.
WorkGames.registerGame('daily-grind', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    let art = null; // the look: chalkboard.js or classic.js
    const looks = await kit.looks(root, { signal, storage }, {
      theme: 'daily-grind',
      name: 'Chalkboard',
      load: () =>
        Promise.all([kit.css('games/daily-grind/chalkboard.css'), kit.script('games/daily-grind/doodles.js'), kit.script('games/daily-grind/chalkboard.js')]).then(() => WorkGames.dailyGrind.loadChalkboard()),
      loadClassic: () => Promise.all([kit.css('games/daily-grind/classic.css'), kit.script('games/daily-grind/classic.js')]),
      onSwitch: wear,
    });
    if (signal.aborted) return null;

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
    // The look draws them; this only makes room and says which.
    const iconFor = (id) => {
      const span = h('span', { class: 'dg-icon', 'data-icon': id });
      if (art) art.icon(span, id);
      return span;
    };

    // ================================================================ DOM
    const countEl = h('div', { class: 'dg-count' });
    const rateEl = h('div', { class: 'dg-rate' });
    const cup = h('button', { class: 'dg-cup', type: 'button', 'aria-label': 'Brew a cup' });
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
        iconFor(p.id),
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
      // Where it was clicked, or null for the keyboard.
      const rect = fxLayer.getBoundingClientRect();
      tell('brew', { at: event && event.clientX ? { x: event.clientX - rect.left, y: event.clientY - rect.top } : null, text: `+${fmt(value, true)}` });
      render(true);
    }
    cup.addEventListener('click', brew, { signal });

    function buyProducer(p) {
      const n = buyAmount;
      const price = priceFor(p, n);
      if (s.cups < price) return;
      s.cups -= price;
      s.owned[p.id] = (s.owned[p.id] || 0) + n;
      tell('hire', p.id);
      render(true);
    }

    function buyUpgrade(u) {
      if (s.upgrades.includes(u.id) || s.cups < u.cost) return;
      s.cups -= u.cost;
      s.upgrades.push(u.id);
      tell('upgrade', u);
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
      const btn = h('button', { class: 'dg-golden', type: 'button', 'aria-label': 'Golden bean! Click it.' }, iconFor('golden'));
      btn.style.left = `${10 + Math.random() * 80}%`;
      btn.style.top = `${15 + Math.random() * 70}%`;
      btn.addEventListener('click', () => catchGolden(), { signal });
      app.append(btn);
      golden = { el: btn, left: 13 };
      tell('golden', btn);
    }

    function catchGolden() {
      if (!golden) return;
      golden.el.remove();
      golden = null;
      s.goldenClicks += 1;
      tell('caught');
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
            const btn = h('button', { class: `dg-upgrade dg-upgrade--t${u.tier}`, type: 'button', 'data-id': u.id, onclick: () => buyUpgrade(u) }, iconFor(u.icon));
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

    // ================================================================ looks
    // What a look may use. Looks never change the game.
    const G = {
      h, app, left, cup, fxLayer, store, PRODUCERS, fmt,
      get owned() { return s.owned; },
      get upgrades() { return s.upgrades; },
      get rush() { return buffs.length > 0; },
    };

    function wear() {
      if (art) art.remove();
      art = looks.id === 'new' ? WorkGames.dailyGrind.chalkboard(G) : WorkGames.dailyGrind.classic(G);
      for (const el of app.querySelectorAll('.dg-icon')) art.icon(el, el.dataset.icon);
    }
    function tell(name, data) {
      if (art) art.on(name, data);
    }

    // ================================================================ persistence
    function save() {
      s.saved = Date.now();
      storage.set('save', s);
    }

    function resetGame() {
      s = fresh();
      buffs = [];
      tell('wiped');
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
          options: [looks.option()],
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
    wear();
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
        options: [looks.option()],
        buttons: [{ label: 'Back to work', primary: true, onClick: () => overlay.hide() }],
      });
    } else if (s.total === 0) {
      overlay.show({
        title: 'Daily Grind',
        text: 'Click the cup (or press Space) to brew coffee. Spend cups on interns, machines and cafés that brew for you, then on upgrades. Catch the golden beans!',
        options: [looks.option()],
        buttons: [
          { label: 'Start brewing', primary: true, onClick: () => overlay.hide() },
          { label: 'Menu', onClick: exit },
        ],
      });
    }
    render(true);

    if (/[?&]debug\b/.test(location.search)) {
      window.__dailyGrind = { G, looks, get s() { return s; }, cps, clickValue, spawnGolden, catchGolden, get golden() { return golden; }, save };
    }
    return () => {
      save();
      art.remove();
      if (window.__dailyGrind) delete window.__dailyGrind;
    };
  },
});
