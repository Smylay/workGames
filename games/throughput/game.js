// Throughput: a traffic-logistics incremental. Run trucks between forests, farms, mines and pits,
// the factories that refine their goods, and the markets and rail yard that buy them, through a
// seeded town whose own traffic swells at rush hour. Earn money from deliveries, then fight the
// queues: signs, traffic lights with a phase editor, roundabouts, turn lanes, wider roads, new
// bridges and bypasses. Meeting a regional goal opens the next district.
WorkGames.registerGame('throughput', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await Promise.all([kit.css('games/throughput/style.css'), kit.script('games/throughput/gen.js')]);
    await kit.script('games/throughput/sim.js');
    if (signal.aborted) return null;
    const TP = WorkGames.throughput;
    const DEBUG = /[?&]debug\b/.test(location.search);
    const GOODS = TP.GOODS;
    const TYPES = TP.SITE_TYPES;

    // ================================================================ tuning
    const DT = 1 / 30; // simulation step (s)
    const START_CASH = 2500;
    const MODELS = {
      van: { name: 'Van', cap: 2, price: 500, upkeep: 4, licence: 0, text: 'Small and nimble.' },
      hauler: { name: 'Hauler', cap: 4, price: 1300, upkeep: 9, licence: 2000, text: 'Twice the load, a little slower.' },
      express: { name: 'Express', cap: 4, price: 2900, upkeep: 15, licence: 14000, text: '30% faster than anything else.' },
      freighter: { name: 'Freighter', cap: 8, price: 3200, upkeep: 20, licence: 9000, text: 'Huge load; long and slow to pull away.' },
    };
    const MODEL_ORDER = ['van', 'hauler', 'express', 'freighter'];
    const PAY = { market: 1, export: 0.7, factory: 0.5 }; // share of a good's value paid on delivery
    const LOAD_TIME = 0.55; // seconds per unit at a bay
    const PARTIAL_WAIT = 12; // a truck leaves with a part load after waiting this long
    const BUFFER_CAP = [12, 20, 32, 50, 80];
    const UPGRADES = {
      speed: { name: 'Speed', max: 5, base: 900, mult: 2.1, text: '+35% output' },
      buffer: { name: 'Storage', max: 4, base: 600, mult: 2.0, text: 'holds more' },
      bays: { name: 'Loading bays', max: 3, base: 1200, mult: 2.4, text: 'one more truck at a time' },
    };
    const COST = { lights: 2000, roundabout: 5000, pocket: 1500, widenPerPx: 28 };
    const SELL_BACK = 0.5;
    const HOLD = 30; // seconds every goal must hold
    const STATS_WINDOW = 180; // seconds of deliveries behind the route figures: longer than a slow round trip
    const CONTRACTS = [
      { goods: { planks: 2, flour: 2 }, bonus: 3000 },
      { goods: { planks: 4, flour: 3, steel: 2 }, bonus: 8000 },
      { goods: { steel: 3, glass: 2, tools: 2 }, bonus: 20000 },
      { goods: { furniture: 2, bread: 3, tools: 3 }, bonus: 45000 },
      { goods: { windows: 2, furniture: 3, bread: 4 }, bonus: 90000 },
    ];
    const CAR_COLORS = ['#d9d4c7', '#5d6b7a', '#9a3b3b', '#3b5d8a', '#c9b458', '#eeeeee', '#36463a', '#8a5a9a', '#b86b3c', '#2c2f36'];
    const HOUSE_COLORS = [
      ['#c98b6b', '#a7684b'],
      ['#c2b195', '#9c8b70'],
      ['#ad9fbe', '#8a7d9b'],
      ['#d9b77a', '#b39155'],
    ];

    const fmt = (n) => (n < 0 ? '−$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US');
    const fmt1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
    const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
    const COMPASS = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
    const compass = (a) => COMPASS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];

    // ================================================================ state
    let world = null;
    let sim = null;
    let mods = null;
    let sites = [];
    let siteByNode = new Map();
    let routes = [];
    let S = null; // the save: everything that persists
    let speed = 1;
    let paused = false;
    let nextTruckId = 1;
    let deliveries = []; // [time, good, units] for the last minute
    let terrain = null;
    let houseGrid = null;
    let alerts = [];
    let selected = null; // { kind: 'site'|'junction'|'road'|'route'|'projects'|'fleet'|'truck', ... }
    let tool = 'select';
    let picking = null; // { from: site } while choosing a route's destination
    let overlayMode = { flow: false, jam: false };
    let hoverPhase = -1;
    const cam = { x: 0, y: 0, z: 0.5 };

    // ================================================================ DOM
    const ui = h('div', { class: 'tp' });
    const canvas = h('canvas', { class: 'tp-canvas' });
    const g = canvas.getContext('2d');
    const svg = (inner) => {
      const span = h('span', { 'aria-hidden': 'true', style: 'display:grid' });
      span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
      return span;
    };

    const topTown = h('span', { class: 'tp-top__town' });
    const topCash = h('span', { class: 'tp-top__cash' });
    const topRate = h('span', { class: 'tp-top__rate' });
    const topClock = h('span', { class: 'tp-top__clock' });
    const speedBtns = [0, 1, 2, 4].map((v) =>
      h('button', { type: 'button', title: v ? `${v}× speed` : 'Pause (Space)', 'aria-pressed': 'false', onclick: () => setSpeed(v) }, v ? `${v}×` : '❚❚'),
    );
    const menuBtn = h('button', { class: 'tp-iconbtn', type: 'button', title: 'Menu (Esc)', onclick: () => openMenu() }, '☰');
    const top = h('div', { class: 'tp-top tp-box' }, topTown, topCash, topRate, topClock, h('div', { class: 'tp-speed' }, speedBtns), menuBtn);

    const contractEl = h('div', { class: 'tp-contract tp-box' });

    const TOOLS = [
      { id: 'select', key: '1', name: 'Select', text: 'Inspect sites, junctions, roads and trucks.', icon: '<path d="M5 3l14 8-6 1.5L10 19z"/>' },
      { id: 'route', key: '2', name: 'New route', text: 'Click a site with goods, then where they should go.', icon: '<rect x="2" y="7" width="12" height="9" rx="1"/><path d="M14 10h4l3 3v3h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>' },
      { id: 'signs', key: '3', name: 'Signs', text: 'Click a road where it meets a junction to switch between priority, yield and stop. Free.', icon: '<path d="M4 5h16L12 19z"/>' },
      { id: 'lights', key: '4', name: 'Traffic lights', text: `Click a junction to fit lights (${fmt(COST.lights)}), then set its phases.`, icon: '<rect x="8" y="2.5" width="8" height="19" rx="2"/><circle cx="12" cy="7" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="12" cy="17" r="1.6"/>' },
      { id: 'roundabout', key: '5', name: 'Roundabout', text: `Click a junction to build a roundabout (${fmt(COST.roundabout)}).`, icon: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>' },
      { id: 'lane', key: '6', name: 'Turn lane', text: `Click a road just before a junction to add a turn lane there (${fmt(COST.pocket)}): right turners and left turners stop holding each other up.`, icon: '<path d="M8 21V9a4 4 0 0 1 4-4h6"/><path d="M15 2l3 3-3 3"/><path d="M8 21V3"/>' },
      { id: 'widen', key: '7', name: 'Widen road', text: 'Click a road to give it two lanes each way.', icon: '<path d="M6 3v18M18 3v18M12 4v3M12 10.5v3M12 17v3"/>' },
    ];
    const toolBtns = {};
    const tip = h('div', { class: 'tp-tip', hidden: true });
    const toolsEl = h('div', { class: 'tp-tools tp-box' });
    for (const t of TOOLS) {
      const b = h('button', { class: 'tp-tool', type: 'button', 'aria-label': t.name, 'aria-pressed': 'false', onclick: () => setTool(t.id) }, svg(t.icon), h('span', { class: 'tp-tool__key' }, t.key));
      b.addEventListener('pointerenter', () => showTip(b, t.name, t.text), { signal });
      b.addEventListener('pointerleave', () => (tip.hidden = true), { signal });
      toolBtns[t.id] = b;
      toolsEl.append(b);
    }

    const panel = h('div', { class: 'tp-panel tp-box', hidden: true });
    const hint = h('div', { class: 'tp-hint', hidden: true });

    const dockBtn = (label, key, onclick) => h('button', { type: 'button', 'aria-pressed': 'false', onclick, title: key ? `${label} (${key})` : label }, label);
    const overviewBtn = dockBtn('Overview', 'O', () => toggleDrawer());
    const alertBadge = h('span', { class: 'tp-badge', hidden: true });
    overviewBtn.append(alertBadge);
    const projectsBtn = dockBtn('Projects', 'P', () => toggleSelect({ kind: 'projects' }));
    const fleetBtn = dockBtn('Fleet', 'F', () => toggleSelect({ kind: 'fleet' }));
    const dock = h('div', { class: 'tp-dock tp-box' }, overviewBtn, fleetBtn, projectsBtn);

    const flowBtn = h('button', { type: 'button', 'aria-pressed': 'false', title: 'Show where goods flow', onclick: () => toggleView('flow') }, 'Goods flow');
    const jamBtn = h('button', { type: 'button', 'aria-pressed': 'false', title: 'Colour roads by how jammed they are', onclick: () => toggleView('jam') }, 'Congestion');
    const zoomIn = h('button', { type: 'button', title: 'Zoom in (+)', onclick: () => zoomAt(1.25) }, '+');
    const zoomOut = h('button', { type: 'button', title: 'Zoom out (−)', onclick: () => zoomAt(0.8) }, '−');
    const views = h('div', { class: 'tp-views tp-box' }, flowBtn, jamBtn, zoomOut, zoomIn);

    const drawerTable = h('div', { class: 'tp-drawer__main' });
    const graph = h('canvas', { class: 'tp-graph' });
    const alertList = h('ul', { class: 'tp-alerts' });
    const drawer = h('div', { class: 'tp-drawer tp-box', hidden: true }, drawerTable, h('div', { class: 'tp-drawer__side' }, h('p', { class: 'tp-sec__title' }, 'Cash, last 12 minutes'), graph, h('p', { class: 'tp-sec__title' }, 'Alerts'), alertList));

    ui.append(canvas, top, contractEl, toolsEl, panel, dock, views, drawer, hint, tip);
    root.append(ui);
    const overlay = kit.overlay(root);
    overlay.el.classList.add('tp-overlay');

    function showTip(el, title, text) {
      tip.replaceChildren(h('b', {}, title), text);
      tip.hidden = false;
      const r = el.getBoundingClientRect();
      const rr = ui.getBoundingClientRect();
      tip.style.left = `${r.right - rr.left + 8}px`;
      tip.style.top = `${r.top - rr.top}px`;
    }

    // ================================================================ world setup
    function siteAccepts(site, good) {
      if (!good) return false;
      if (site.kind === 'factory') return good in site.spec.in;
      if (site.kind === 'market') return GOODS[good].tier >= 1;
      if (site.kind === 'export') return true;
      return false;
    }
    const capOf = (site) => BUFFER_CAP[site.lvl.buffer];
    const rateOf = (site) => (site.spec.rate || 0) * (1 + 0.35 * site.lvl.speed);
    const baysOf = (site) => 1 + site.lvl.bays;
    const upgradeCost = (key, lvl) => Math.round((UPGRADES[key].base * Math.pow(UPGRADES[key].mult, lvl)) / 50) * 50;
    const terminalOf = (site) => sim.net.terminals.get(site.node);
    const districtName = (d) => (world.districts[d] ? world.districts[d].name : `District ${d + 1}`);
    const unlockCount = () => world.districts.length - 1;

    function newSave(opts) {
      return {
        v: 1,
        opts,
        cash: START_CASH,
        time: 0,
        unlocked: 1,
        contract: 0,
        hold: 0,
        sites: {},
        routes: [],
        licences: { van: true },
        projects: [],
        widened: [],
        pockets: [],
        controls: {},
        hist: [],
        stats: { earned: 0, delivered: 0, spent: 0 },
        nextRoute: 1,
      };
    }

    function startWorld(save) {
      S = save;
      world = TP.generate(S.opts);
      mods = {
        extra: [],
        widened: new Set(S.widened),
        pockets: new Set(S.pockets),
        controls: new Map(Object.entries(S.controls).map(([k, v]) => [Number(k), v])),
      };
      for (const id of S.projects) {
        const p = world.projects.find((q) => q.id === id);
        if (p) for (const [a, b] of p.edges) mods.extra.push([a, b, { bridge: p.kind === 'bridge' }]);
      }
      sim = TP.createSim(world, mods, {
        arrive: onArrive,
        lost: onLost,
      });
      sim.time = S.time || 0;
      sites = world.sites.map((ws) => {
        const spec = TYPES[ws.type];
        const saved = S.sites[ws.id] || {};
        const site = {
          ...ws,
          spec,
          kind: spec.kind,
          lvl: { speed: 0, buffer: 0, bays: 0, ...(saved.l || {}) },
          out: saved.o || 0,
          inp: {},
          prog: 0,
          bays: [],
          yard: [],
          exitQ: [],
          idle: 0,
          refused: -Infinity,
        };
        if (spec.in) for (const good in spec.in) site.inp[good] = (saved.i && saved.i[good]) || 0;
        return site;
      });
      siteByNode = new Map(sites.map((s) => [s.node, s]));
      routes = [];
      for (const r of S.routes) {
        const from = sites[r.f];
        const to = sites[r.t];
        if (!from || !to) continue;
        const route = makeRoute(from, to, r.g, r.id);
        r.k.forEach((model, i) => addTruck(route, model, i * 2.5));
      }
      S.routes = null;
      deliveries = [];
      buildRoadPaths();
      terrain = bakeTerrain();
      houseGrid = indexHouses();
      selected = null;
      picking = null;
      tool = 'select';
      overlayMode = { flow: false, jam: false };
      refreshTools();
      frameStart();
      renderPanel();
      renderContract(true);
      renderDrawer(true);
      topTown.textContent = world.townName;
    }

    function frameStart() {
      // Frame the starting district's sites.
      const own = sites.filter((s) => s.district === 0);
      const xs = own.map((s) => s.x);
      const ys = own.map((s) => s.y);
      const w = ui.clientWidth || 1200;
      const hh = ui.clientHeight || 800;
      const bw = Math.max(...xs) - Math.min(...xs) + 360;
      const bh = Math.max(...ys) - Math.min(...ys) + 360;
      cam.z = clamp(Math.min(w / bw, hh / bh), minZoom(), 1.4);
      cam.x = (Math.max(...xs) + Math.min(...xs)) / 2;
      cam.y = (Math.max(...ys) + Math.min(...ys)) / 2;
      clampCam();
    }
    const minZoom = () => Math.min((ui.clientWidth || 1200) / world.W, (ui.clientHeight || 800) / world.H) * 0.9;
    function clampCam() {
      cam.z = clamp(cam.z, minZoom(), 4);
      cam.x = clamp(cam.x, 0, world.W);
      cam.y = clamp(cam.y, 0, world.H);
    }

    // ================================================================ routes and trucks
    function makeRoute(from, to, good, id) {
      const route = { id: id || S.nextRoute++, from, to, good, trucks: [], log: [], born: sim ? sim.time : 0 };
      if (id && id >= S.nextRoute) S.nextRoute = id + 1;
      routes.push(route);
      return route;
    }
    const routeName = (r) => `${GOODS[r.good].name}: ${r.from.name} → ${r.to.name}`;

    function addTruck(route, model, delay = 0) {
      const truck = { id: nextTruckId++, route, model, cargo: 0, state: 'yard', site: route.from, veh: null, t: 0, wait: delay ? -delay : 0, mode: 'load' };
      route.trucks.push(truck);
      route.from.yard.push(truck);
      return truck;
    }
    function removeTruck(truck) {
      const route = truck.route;
      route.trucks.splice(route.trucks.indexOf(truck), 1);
      if (truck.veh && !truck.veh.gone && !truck.veh.parked) sim.despawn(truck.veh);
      for (const s of [truck.site].filter(Boolean)) {
        for (const list of [s.bays, s.yard, s.exitQ]) {
          const i = list.indexOf(truck);
          if (i >= 0) list.splice(i, 1);
        }
      }
      truck.gone = true;
    }
    function buyTruck(route, model) {
      const m = MODELS[model];
      if (!S.licences[model]) return toast(`You need a ${m.name} licence first (Fleet).`);
      if (!spend(m.price)) return;
      addTruck(route, model);
      afterChange();
    }
    function sellTruck(route, model) {
      // Prefer one that's parked; else the one furthest from finishing its trip.
      const list = route.trucks.filter((t) => !model || t.model === model);
      if (!list.length) return;
      const truck = list.find((t) => t.state === 'yard') || list.find((t) => t.state !== 'bay' || !t.cargo) || list[list.length - 1];
      S.cash += MODELS[truck.model].price * SELL_BACK;
      removeTruck(truck);
      afterChange();
    }
    function retireRoute(route) {
      for (const t of route.trucks.slice()) {
        S.cash += MODELS[t.model].price * SELL_BACK;
        removeTruck(t);
      }
      routes.splice(routes.indexOf(route), 1);
      if (selected && selected.kind === 'route' && selected.route === route) selected = null;
      afterChange();
    }
    function createRoute(from, to) {
      if (!spend(MODELS.van.price)) return null;
      const route = makeRoute(from, to, from.spec.out);
      addTruck(route, 'van');
      toast(`New route: ${routeName(route)}. Buy more trucks as it gets busy.`, 2600);
      afterChange();
      return route;
    }
    function spend(cost) {
      if (S.cash < cost) {
        toast(`Not enough cash: that costs ${fmt(cost)}.`);
        return false;
      }
      S.cash -= cost;
      S.stats.spent += cost;
      return true;
    }

    // A truck reached a site's gate: in it goes if there's room in the yard.
    function onArrive(veh, T) {
      const site = siteByNode.get(T.node);
      const truck = veh.owner;
      if (!site || !truck || truck.gone) return true;
      if (site.bays.length + site.yard.length >= baysOf(site) * (site.kind === 'factory' ? 2 : 1) + 2 + baysOf(site)) {
        site.refused = sim.time;
        return false;
      }
      truck.veh = null;
      truck.state = 'yard';
      truck.site = site;
      truck.wait = 0;
      truck.t = 0;
      truck.mode = site === truck.route.to ? 'unload' : 'load';
      site.yard.push(truck);
      return true;
    }
    // The network changed under a truck and it couldn't be placed: send it home.
    function onLost(veh) {
      const truck = veh.owner;
      if (!truck || truck.gone) return;
      truck.veh = null;
      truck.state = 'yard';
      truck.site = truck.cargo ? truck.route.to : truck.route.from;
      truck.mode = truck.site === truck.route.to ? 'unload' : 'load';
      truck.site.yard.push(truck);
    }

    function deliver(site, good, units, route) {
      const mult = site.kind === 'factory' ? PAY.factory : site.kind === 'export' ? PAY.export : PAY.market;
      const pay = GOODS[good].value * mult * units;
      S.cash += pay;
      S.stats.earned += pay;
      S.stats.delivered += units;
      if (site.kind === 'factory') site.inp[good] += units;
      route.log.push([sim.time, units, pay]);
      deliveries.push([sim.time, good, units]);
    }

    // ================================================================ economy step
    function stepSites(dt) {
      for (const site of sites) {
        if (site.district >= S.unlocked) continue;
        const cap = capOf(site);
        if (site.kind === 'source') site.out = Math.min(cap, site.out + (rateOf(site) / 60) * dt);
        else if (site.kind === 'factory') {
          const ready = Object.keys(site.spec.in).every((gd) => site.inp[gd] >= 1);
          if (ready && site.out <= cap - 1) {
            site.prog += (rateOf(site) / 60) * dt;
            site.idle = 0;
            if (site.prog >= 1) {
              site.prog -= 1;
              for (const gd in site.spec.in) site.inp[gd] -= 1;
              site.out += 1;
            }
          } else site.idle += dt;
        }
        // Bays
        for (let i = site.bays.length - 1; i >= 0; i--) {
          const t = site.bays[i];
          const cap2 = MODELS[t.model].cap;
          t.t += dt;
          let done = false;
          if (t.mode === 'load') {
            while (t.t >= LOAD_TIME && t.cargo < cap2 && site.out >= 1) {
              site.out -= 1;
              t.cargo++;
              t.t -= LOAD_TIME;
            }
            if (site.out < 1) t.t = Math.min(t.t, LOAD_TIME);
            if (t.cargo < cap2 && site.out < 1) t.wait += dt;
            done = t.cargo >= cap2 || (t.cargo > 0 && t.wait >= PARTIAL_WAIT);
          } else {
            const room = () => site.kind !== 'factory' || site.inp[t.route.good] < capOf(site);
            while (t.t >= LOAD_TIME && t.cargo > 0 && room()) {
              t.cargo--;
              deliver(site, t.route.good, 1, t.route);
              t.t -= LOAD_TIME;
            }
            if (t.cargo > 0 && !room()) {
              t.t = Math.min(t.t, LOAD_TIME);
              t.wait += dt;
            }
            done = t.cargo === 0;
          }
          if (done) {
            site.bays.splice(i, 1);
            t.state = 'exit';
            site.exitQ.push(t);
          }
        }
        // Loading and unloading have their own bays, so a truck waiting for goods to collect
        // can never block the delivery that would make them.
        for (let i = 0; i < site.yard.length; i++) {
          const t = site.yard[i];
          if (t.wait < 0) continue;
          let busy = 0;
          for (const b of site.bays) if (b.mode === t.mode) busy++;
          if (busy >= baysOf(site)) continue;
          site.yard.splice(i--, 1);
          t.state = 'bay';
          t.t = 0;
          t.wait = 0;
          site.bays.push(t);
        }
        for (const t of site.yard) if (t.wait < 0) t.wait += dt;
        // Out of the gate when the access road has room
        if (site.exitQ.length) {
          const t = site.exitQ[0];
          const T = terminalOf(site);
          const dest = t.mode === 'load' ? t.route.to : t.route.from;
          const destT = terminalOf(dest);
          if (T && destT) {
            const veh = sim.spawn({ kind: t.model, link: T.outLink, s: Math.min(T.outLink.L - 1, TP.VEHICLES[t.model].len + 2), dest: { T: destT }, owner: t, color: GOODS[t.route.good].color, v: 3 });
            if (veh) {
              site.exitQ.shift();
              t.veh = veh;
              t.state = 'road';
              t.site = null;
              t.mode = dest === t.route.to ? 'unload' : 'load';
            }
          }
        }
      }
    }

    function gameStep(dt) {
      sim.step(dt);
      stepSites(dt);
      let upkeep = 0;
      for (const r of routes) for (const t of r.trucks) upkeep += MODELS[t.model].upkeep;
      S.cash -= (upkeep / 60) * dt;
      S.time = sim.time;
      // Contract
      const c = contractAt(S.contract);
      const now = sim.time;
      while (deliveries.length && deliveries[0][0] < now - 60) deliveries.shift();
      const met = Object.entries(c.goods).every(([gd, n]) => rate(gd) >= n);
      S.hold = met ? S.hold + dt : 0;
      if (S.hold >= HOLD) completeContract(c);
      if (Math.floor(now / 5) !== Math.floor((now - dt) / 5)) {
        S.hist.push(Math.round(S.cash));
        if (S.hist.length > 144) S.hist.shift();
      }
    }
    function rate(good) {
      let n = 0;
      for (const d of deliveries) if (d[1] === good) n += d[2];
      return n;
    }

    // ================================================================ contracts
    function contractAt(i) {
      if (i < unlockCount() && CONTRACTS[i]) return { ...CONTRACTS[i], unlocks: i + 1, index: i };
      // Growth goals after every district is open: bigger rates of what the town makes.
      const k = i - Math.min(unlockCount(), CONTRACTS.length) + 1;
      const made = [...new Set(sites.filter((s) => s.kind === 'factory').map((s) => s.spec.out))];
      const pick = [];
      for (let j = 0; j < 3 && j < made.length; j++) pick.push(made[(i * 2 + j * 3) % made.length]);
      const goods = {};
      for (const gd of [...new Set(pick)]) goods[gd] = Math.round(2 + k * 1.5 + (GOODS[gd].tier === 1 ? 2 : 0));
      return { goods, bonus: 40000 * k + 60000, unlocks: null, index: i, growth: k };
    }
    function completeContract(c) {
      S.cash += c.bonus;
      S.stats.earned += c.bonus;
      S.hold = 0;
      S.contract++;
      if (c.unlocks) {
        S.unlocked = Math.max(S.unlocked, c.unlocks + 1);
        const d = world.districts[c.unlocks];
        toast(`Goal met! ${fmt(c.bonus)} bonus, and ${d.name} is open: new industries to connect.`, 4200);
        flyTo(d.x, d.y, 0.55);
      } else toast(`Growth goal met! ${fmt(c.bonus)} bonus.`, 3600);
      renderContract(true);
      renderPanel();
      save();
    }

    // ================================================================ junction / road edits
    function setControl(node, ctl, needsRebuild) {
      mods.controls.set(node, JSON.parse(JSON.stringify(ctl)));
      if (needsRebuild) sim.rebuild(mods);
      else {
        const J = sim.net.junctions.get(node);
        J.control = TP.normaliseControl(J, ctl);
        if (J.control.type === 'lights') J.ph %= J.control.phases.length;
      }
      afterChange();
    }
    function roundaboutFits(J) {
      return J.arms.length >= 3 && J.arms.every((a) => a.road.len - (a.road.a === J.node ? a.road.trimB : a.road.trimA) >= 42 + 14);
    }
    function convertJunction(J, type) {
      const cur = J.control.type;
      if (cur === type) return;
      if (type === 'lights') {
        if (!spend(COST.lights)) return;
        setControl(J.node, { type: 'lights', phases: TP.defaultPhases(J), yellow: 2.5 }, cur === 'roundabout');
        toast('Lights fitted. Each phase gives a green to the turns you tick.', 2600);
      } else if (type === 'roundabout') {
        if (!roundaboutFits(J)) return toast('The roads here are too short for a roundabout.');
        if (!spend(COST.roundabout)) return;
        setControl(J.node, { type: 'roundabout' }, true);
      } else {
        setControl(J.node, { type: 'signs' }, cur === 'roundabout');
      }
    }
    function cycleSign(J, arm) {
      if (J.control.type !== 'signs') {
        select({ kind: 'junction', node: J.node });
        return toast('This junction has lights or a roundabout. Switch it back to signs in its panel first.');
      }
      const signs = { ...J.control.signs };
      signs[arm.key] = { major: 'yield', yield: 'stop', stop: 'major' }[signs[arm.key]] || 'yield';
      setControl(J.node, { type: 'signs', signs });
    }
    function togglePocket(link) {
      if (mods.pockets.has(link.approach)) {
        mods.pockets.delete(link.approach);
      } else {
        if (link.lanes > 1) return toast('That road already has two lanes.');
        if (!spend(COST.pocket)) return;
        mods.pockets.add(link.approach);
      }
      sim.rebuild(mods);
      afterChange();
    }
    const widenCost = (road) => Math.max(2000, Math.round((road.len * COST.widenPerPx) / 100) * 100);
    function widenRoad(road) {
      if (road.lanes > 1) return toast('Already two lanes each way.');
      if (road.access) return toast('Site entrances can’t be widened.');
      if (!spend(widenCost(road))) return;
      for (const k of road.keys) mods.widened.add(k);
      sim.rebuild(mods);
      toast('Road widened to two lanes each way.');
      afterChange();
    }
    function buildProject(p) {
      if (S.projects.includes(p.id)) return;
      if (!spend(p.cost)) return;
      S.projects.push(p.id);
      for (const [a, b] of p.edges) mods.extra.push([a, b, { bridge: p.kind === 'bridge' }]);
      sim.rebuild(mods);
      toast(p.kind === 'bridge' ? 'Bridge open!' : 'Bypass open!', 2200);
      afterChange();
    }

    function afterChange() {
      buildRoadPaths();
      renderPanel();
      renderDrawer(true);
      save();
    }

    // ================================================================ save / load
    function serialise() {
      const out = { ...S };
      out.routes = routes.map((r) => ({ id: r.id, f: r.from.id, t: r.to.id, g: r.good, k: r.trucks.map((t) => t.model) }));
      out.sites = {};
      for (const s of sites) {
        const l = s.lvl;
        if (l.speed || l.buffer || l.bays || s.out > 0.01 || Object.values(s.inp).some((v) => v > 0)) out.sites[s.id] = { l, o: Math.round(s.out * 100) / 100, i: s.inp };
      }
      out.widened = [...mods.widened];
      out.pockets = [...mods.pockets];
      out.controls = Object.fromEntries(mods.controls);
      out.time = sim.time;
      return out;
    }
    function save() {
      if (!S) return;
      try {
        storage.set('save', serialise());
      } catch (e) {
        // storage full or unavailable: keep playing
      }
    }
    function loadSave() {
      const s = storage.get('save', null);
      if (!s || s.v !== 1 || !s.opts || !TP.SIZES[s.opts.size]) return null;
      return s;
    }

    // ================================================================ panels
    let live = []; // updaters for numbers inside the open panel
    const liveText = (fn) => {
      const el = h('span', { class: 'tp-row__value' }, fn());
      live.push(() => {
        const v = fn();
        if (el.textContent !== v) el.textContent = v;
      });
      return el;
    };
    const head = (title, sub) =>
      h(
        'div',
        { class: 'tp-panel__head' },
        h('h3', { class: 'tp-panel__title' }, title, sub && h('span', { class: 'tp-panel__sub' }, sub)),
        h('button', { class: 'tp-close', type: 'button', 'aria-label': 'Close', onclick: () => select(null) }, '×'),
      );
    const sec = (title, ...children) => h('div', { class: 'tp-sec' }, title && h('p', { class: 'tp-sec__title' }, title), children);
    const btn = (label, onclick, opts = {}) =>
      h('button', { class: `tp-btn ${opts.primary ? 'tp-btn--primary' : ''} ${opts.small ? 'tp-btn--small' : ''} ${opts.danger ? 'tp-btn--danger' : ''}`, type: 'button', disabled: opts.disabled, title: opts.title, onclick }, label);
    const swatch = (good) => h('i', { class: 'tp-swatch', style: `background:${GOODS[good].color}` });
    function bufferBar(get, color) {
      const fill = h('div', { class: 'tp-buffer__fill', style: `background:${color}` });
      const text = h('div', { class: 'tp-buffer__text' });
      const el = h('div', { class: 'tp-buffer' }, fill, text);
      const upd = () => {
        const [v, cap] = get();
        fill.style.width = `${clamp(v / cap, 0, 1) * 100}%`;
        text.textContent = `${Math.floor(v)} / ${cap}`;
      };
      upd();
      live.push(upd);
      return el;
    }

    function select(sel) {
      selected = sel;
      hoverPhase = -1;
      renderPanel();
    }
    function toggleSelect(sel) {
      if (selected && selected.kind === sel.kind && (sel.kind === 'projects' || sel.kind === 'fleet')) select(null);
      else select(sel);
    }

    function renderPanel() {
      live = [];
      projectsBtn.setAttribute('aria-pressed', String(!!selected && selected.kind === 'projects'));
      fleetBtn.setAttribute('aria-pressed', String(!!selected && selected.kind === 'fleet'));
      if (!selected || !world) {
        panel.hidden = true;
        ui.classList.remove('has-panel');
        if (world && !drawer.hidden) drawGraph(); // the graph was hidden behind the panel
        return;
      }
      ui.classList.add('has-panel');
      let content = null;
      if (selected.kind === 'site') content = sitePanel(sites[selected.id]);
      else if (selected.kind === 'junction') {
        const J = sim.net.junctions.get(selected.node);
        content = J ? junctionPanel(J) : null;
      } else if (selected.kind === 'road') {
        const r = sim.net.roads.find((x) => x.id === selected.id);
        content = r ? roadPanel(r) : null;
      } else if (selected.kind === 'route') content = routes.includes(selected.route) ? routePanel(selected.route) : null;
      else if (selected.kind === 'projects') content = projectsPanel();
      else if (selected.kind === 'fleet') content = fleetPanel();
      if (!content) {
        selected = null;
        panel.hidden = true;
        ui.classList.remove('has-panel');
        if (!drawer.hidden) drawGraph();
        return;
      }
      const scroll = panel.scrollTop;
      panel.replaceChildren(...[].concat(content));
      panel.hidden = false;
      panel.scrollTop = scroll;
    }

    function sitePanel(site) {
      const spec = site.spec;
      const locked = site.district >= S.unlocked;
      const kindText = { source: 'Produces', factory: 'Factory', market: 'Market: buys finished and refined goods', export: 'Rail yard: buys anything at 70%' }[site.kind];
      const parts = [head(site.name, `${districtName(site.district)} · ${kindText}`)];
      if (locked) {
        parts.push(h('p', { class: 'tp-text' }, `Locked. Meet the regional goal that opens ${districtName(site.district)} to use it.`));
        return parts;
      }
      if (spec.in) {
        parts.push(
          sec(
            'Needs',
            Object.keys(spec.in).map((gd) =>
              h('div', { class: 'tp-row' }, swatch(gd), h('span', { style: 'width:64px' }, GOODS[gd].name), bufferBar(() => [site.inp[gd], capOf(site)], GOODS[gd].color)),
            ),
          ),
        );
      }
      if (spec.out) {
        parts.push(
          sec(
            spec.in ? 'Makes' : 'Produces',
            h('div', { class: 'tp-row' }, swatch(spec.out), h('span', { style: 'width:64px' }, GOODS[spec.out].name), bufferBar(() => [site.out, capOf(site)], GOODS[spec.out].color)),
            h(
              'div',
              { class: 'tp-row' },
              h('span', { class: 'tp-row__label tp-text--dim' }, spec.in ? 'Up to (per min)' : 'Rate (per min)'),
              liveText(() => fmt1(rateOf(site))),
            ),
            spec.in && h('div', { class: 'tp-row' }, h('span', { class: 'tp-row__label tp-text--dim' }, 'Status'), liveText(() => factoryStatus(site))),
          ),
        );
      }
      if (site.kind === 'market' || site.kind === 'export') {
        const goods = Object.keys(GOODS).filter((gd) => siteAccepts(site, gd));
        parts.push(sec('Buys', h('div', { class: 'tp-btns' }, goods.map((gd) => h('span', { class: 'tp-row', style: 'margin:0 6px 0 0' }, swatch(gd), GOODS[gd].name)))));
      }
      parts.push(
        sec(
          'Trucks here',
          h('div', { class: 'tp-row' }, h('span', { class: 'tp-row__label tp-text--dim' }, 'In bays / waiting / leaving'), liveText(() => `${site.bays.length} / ${site.yard.length} / ${site.exitQ.length}`)),
          h('div', { class: 'tp-row' }, h('span', { class: 'tp-row__label tp-text--dim' }, 'Bays'), liveText(() => String(baysOf(site)))),
        ),
      );
      const upg = sec('Upgrades');
      for (const key of Object.keys(UPGRADES)) {
        if (key === 'speed' && !spec.rate) continue;
        const u = UPGRADES[key];
        const lvl = site.lvl[key];
        const maxed = lvl >= u.max;
        const cost = upgradeCost(key, lvl);
        upg.append(
          h(
            'div',
            { class: 'tp-upg' },
            h('span', { class: 'tp-upg__name' }, u.name, h('span', { class: 'tp-pips' }, Array.from({ length: u.max }, (_, i) => h('i', { class: i < lvl ? 'on' : '' })))),
            h('span', { class: 'tp-upg__desc' }, key === 'buffer' ? `holds ${BUFFER_CAP[Math.min(lvl + 1, u.max)]}` : u.text),
            btn(maxed ? 'Max' : fmt(cost), () => {
              if (!spend(cost)) return;
              site.lvl[key]++;
              afterChange();
            }, { disabled: maxed, small: true }),
          ),
        );
      }
      parts.push(upg);
      const mine = routes.filter((r) => r.from === site || r.to === site);
      const rs = sec('Routes');
      if (spec.out) rs.append(h('div', { class: 'tp-btns', style: 'margin-bottom:6px' }, btn(`New ${GOODS[spec.out].name.toLowerCase()} route (${fmt(MODELS.van.price)})`, () => startPicking(site), { primary: true })));
      if (!mine.length) rs.append(h('p', { class: 'tp-text tp-text--dim' }, spec.out ? 'No routes yet. Start one, then click where the goods should go.' : 'Nothing delivers here yet.'));
      for (const r of mine) rs.append(routeRow(r));
      parts.push(rs);
      return parts;
    }
    function factoryStatus(site) {
      const missing = Object.keys(site.spec.in).filter((gd) => site.inp[gd] < 1);
      if (missing.length) return `waiting for ${missing.map((gd) => GOODS[gd].name.toLowerCase()).join(' and ')}`;
      if (site.out > capOf(site) - 1) return 'storage full';
      return 'working';
    }
    function routeRow(r) {
      return h(
        'div',
        { class: 'tp-route' },
        h('div', { class: 'tp-route__line' }, swatch(r.good), h('span', { class: 'tp-route__name' }, `${r.from.name} → ${r.to.name}`), btn('Open', () => select({ kind: 'route', route: r }), { small: true })),
        h('div', { class: 'tp-row' }, h('span', { class: 'tp-row__label tp-text--dim' }, 'Trucks · delivered/min · profit/min'), liveText(() => `${r.trucks.length} · ${routeStats(r).rate} · ${fmt(routeStats(r).profit)}`)),
      );
    }
    function routeStats(r) {
      const now = sim.time;
      while (r.log.length && r.log[0][0] < now - STATS_WINDOW) r.log.shift();
      let units = 0;
      let income = 0;
      for (const [, u, p] of r.log) {
        units += u;
        income += p;
      }
      const span = Math.min(STATS_WINDOW, Math.max(30, now - (r.born || 0))) / 60;
      const upkeep = r.trucks.reduce((a, t) => a + MODELS[t.model].upkeep, 0);
      return { rate: fmt1(units / span), units: units / span, income: income / span, upkeep, profit: income / span - upkeep };
    }

    function routePanel(r) {
      const parts = [head(routeName(r), `${GOODS[r.good].name} · pays ${fmt(GOODS[r.good].value * (r.to.kind === 'factory' ? PAY.factory : r.to.kind === 'export' ? PAY.export : PAY.market))} a unit`)];
      parts.push(
        sec(
          'Performance (last 3 minutes)',
          h('div', { class: 'tp-row' }, h('span', { class: 'tp-row__label tp-text--dim' }, 'Delivered per minute'), liveText(() => routeStats(r).rate)),
          h('div', { class: 'tp-row' }, h('span', { class: 'tp-row__label tp-text--dim' }, 'Income / upkeep per minute'), liveText(() => `${fmt(routeStats(r).income)} / ${fmt(routeStats(r).upkeep)}`)),
          h('div', { class: 'tp-row' }, h('span', { class: 'tp-row__label tp-text--dim' }, 'Profit per minute'), liveText(() => fmt(routeStats(r).profit))),
          h('div', { class: 'tp-row' }, h('span', { class: 'tp-row__label tp-text--dim' }, 'Trucks driving / at sites'), liveText(() => `${r.trucks.filter((t) => t.state === 'road').length} / ${r.trucks.filter((t) => t.state !== 'road').length}`)),
        ),
      );
      const fleet = sec('Fleet');
      for (const model of MODEL_ORDER) {
        const m = MODELS[model];
        const n = r.trucks.filter((t) => t.model === model).length;
        const has = S.licences[model];
        fleet.append(
          h(
            'div',
            { class: 'tp-upg' },
            h('span', { class: 'tp-upg__name' }, `${m.name} × ${n}`),
            h('span', { class: 'tp-upg__desc' }, `carries ${m.cap} · ${fmt(m.upkeep)}/min${has ? '' : ' · needs licence'}`),
            h('div', { class: 'tp-btns', style: 'grid-row:1/3;grid-column:2' }, btn('Sell', () => sellTruck(r, model), { small: true, disabled: !n, title: `Sell one for ${fmt(m.price * SELL_BACK)}` }), btn(`Buy ${fmt(m.price)}`, () => buyTruck(r, model), { small: true, disabled: !has })),
          ),
        );
      }
      parts.push(fleet);
      parts.push(sec(null, h('div', { class: 'tp-btns' }, btn('Show on map', () => flyTo((r.from.x + r.to.x) / 2, (r.from.y + r.to.y) / 2)), btn('Retire route', () => retireRoute(r), { danger: true, title: `Sell every truck at ${SELL_BACK * 100}%` }))));
      return parts;
    }

    function junctionPanel(J) {
      const ctl = J.control;
      const district = districtName(world.nodes[J.node].district);
      const parts = [head(`Junction in ${district}`, `${J.arms.length} roads · ${{ signs: 'priority and signs', lights: 'traffic lights', roundabout: 'roundabout' }[ctl.type]}`)];
      const armName = (arm) => {
        const base = compass(arm.angle);
        const same = J.arms.filter((a) => compass(a.angle) === base);
        return same.length > 1 ? `${base}${same.indexOf(arm) + 1}` : base;
      };
      const typeSeg = h(
        'div',
        { class: 'tp-seg' },
        [
          ['signs', 'Signs', 0],
          ['lights', 'Lights', COST.lights],
          ['roundabout', 'Roundabout', COST.roundabout],
        ].map(([type, label, cost]) =>
          h(
            'button',
            {
              type: 'button',
              'aria-pressed': String(ctl.type === type),
              title: cost && ctl.type !== type ? `Costs ${fmt(cost)}` : '',
              onclick: () => convertJunction(J, type),
            },
            ctl.type !== type && cost ? `${label} ${fmt(cost)}` : label,
          ),
        ),
      );
      parts.push(sec('Control', typeSeg, ctl.type !== 'roundabout' && !roundaboutFits(J) && h('p', { class: 'tp-text tp-text--dim', style: 'margin-top:6px' }, 'Too cramped for a roundabout.')));
      if (ctl.type === 'signs') {
        const s = sec('Who gives way');
        s.append(h('p', { class: 'tp-text tp-text--dim' }, 'Priority roads go first. Yield: wait for a gap. Stop: stop first, then wait for a gap.'));
        for (const arm of J.arms) {
          const seg = h(
            'div',
            { class: 'tp-seg tp-seg--yield' },
            ['major', 'yield', 'stop'].map((v) =>
              h(
                'button',
                {
                  type: 'button',
                  'data-v': v,
                  'aria-pressed': String(ctl.signs[arm.key] === v),
                  onclick: () => setControl(J.node, { type: 'signs', signs: { ...ctl.signs, [arm.key]: v } }),
                },
                { major: 'Priority', yield: 'Yield', stop: 'Stop' }[v],
              ),
            ),
          );
          s.append(h('div', { class: 'tp-arm' }, h('span', { class: 'tp-arm__name' }, armName(arm)), seg));
        }
        parts.push(s);
      } else if (ctl.type === 'lights') {
        parts.push(phaseEditor(J, armName));
      } else {
        parts.push(sec(null, h('p', { class: 'tp-text tp-text--dim' }, 'Traffic going round has priority; everyone entering gives way. Good for steady traffic from every direction.')));
      }
      if (ctl.type !== 'roundabout') {
        const lanes = sec('Turn lanes');
        lanes.append(h('p', { class: 'tp-text tp-text--dim' }, 'A short extra lane before the junction lets right turners pass traffic waiting to go left or straight.'));
        for (const arm of J.arms) {
          const link = arm.inLink;
          const has = mods.pockets.has(link.approach);
          lanes.append(
            h(
              'div',
              { class: 'tp-arm' },
              h('span', { class: 'tp-arm__name' }, armName(arm)),
              link.lanes > 1
                ? h('span', { class: 'tp-text--dim' }, 'two lanes already')
                : btn(has ? 'Remove turn lane' : `Add turn lane ${fmt(COST.pocket)}`, () => togglePocket(link), { small: true }),
            ),
          );
        }
        parts.push(lanes);
      }
      parts.push(
        sec(
          'Right now',
          h('div', { class: 'tp-row' }, h('span', { class: 'tp-row__label tp-text--dim' }, 'Vehicles queuing'), liveText(() => String(queueAt(J).n))),
          h('div', { class: 'tp-row' }, h('span', { class: 'tp-row__label tp-text--dim' }, 'Longest wait'), liveText(() => `${Math.round(queueAt(J).wait)} s`)),
        ),
      );
      return parts;
    }
    function queueAt(J) {
      let n = 0;
      let wait = 0;
      for (const arm of J.arms) {
        for (const v of arm.inLink.vehicles) {
          if (arm.inLink.L - v.s > 80) break;
          if (v.v < 2) {
            n++;
            wait = Math.max(wait, v.stuckT);
          }
        }
      }
      return { n, wait };
    }

    function phaseEditor(J, armName) {
      const ctl = J.control;
      const s = sec('Light phases');
      s.append(h('p', { class: 'tp-text tp-text--dim' }, 'Phases run in order. Tick the turns that get a green in each. Left turns on green still give way to oncoming traffic.'));
      const write = (phases, yellow = ctl.yellow) => setControl(J.node, { type: 'lights', phases, yellow });
      const copy = () => ctl.phases.map((p) => ({ dur: p.dur, moves: p.moves.slice() }));
      ctl.phases.forEach((ph, i) => {
        const card = h('div', { class: `tp-phase ${J.ph === i ? 'is-live' : ''}`, 'data-phase': i });
        card.addEventListener('pointerenter', () => (hoverPhase = i), { signal });
        card.addEventListener('pointerleave', () => (hoverPhase = -1), { signal });
        const setDur = (d) => {
          const ps = copy();
          ps[i].dur = clamp(ps[i].dur + d, 4, 90);
          write(ps);
        };
        card.append(
          h(
            'div',
            { class: 'tp-phase__head' },
            h('span', { class: 'tp-phase__name' }, `Phase ${i + 1}`),
            btn('−2s', () => setDur(-2), { small: true }),
            h('span', { class: 'tp-phase__dur' }, `${ph.dur}s`),
            btn('+2s', () => setDur(2), { small: true }),
            btn('↑', () => {
              const ps = copy();
              [ps[i - 1], ps[i]] = [ps[i], ps[i - 1]];
              write(ps);
            }, { small: true, disabled: i === 0, title: 'Earlier' }),
            btn('↓', () => {
              const ps = copy();
              [ps[i + 1], ps[i]] = [ps[i], ps[i + 1]];
              write(ps);
            }, { small: true, disabled: i === ctl.phases.length - 1, title: 'Later' }),
            btn('×', () => {
              const ps = copy();
              ps.splice(i, 1);
              write(ps);
            }, { small: true, disabled: ctl.phases.length <= 1, title: 'Remove phase' }),
          ),
        );
        for (const arm of J.arms) {
          const avail = new Set(J.movements.filter((m) => m.inArm === arm).map((m) => m.turn));
          const has = (t) => ph.moves.includes(`${arm.key}:${t}`);
          const toggle = (turns) => {
            const ps = copy();
            const set = new Set(ps[i].moves);
            const allOn = turns.every((t) => set.has(`${arm.key}:${t}`));
            for (const t of turns) {
              if (allOn) set.delete(`${arm.key}:${t}`);
              else set.add(`${arm.key}:${t}`);
            }
            ps[i].moves = [...set];
            write(ps);
          };
          const availList = ['L', 'S', 'R'].filter((t) => avail.has(t));
          card.append(
            h(
              'div',
              { class: 'tp-phase__arm' },
              h('span', {}, armName(arm)),
              h(
                'div',
                { class: 'tp-turns' },
                h('button', { type: 'button', 'aria-pressed': String(availList.length > 0 && availList.every(has)), onclick: () => toggle(availList), title: 'Every turn from this road' }, 'Any'),
                ['L', 'S', 'R'].map((t) =>
                  h('button', { type: 'button', disabled: !avail.has(t), 'aria-pressed': String(avail.has(t) && has(t)), onclick: () => toggle([t]), title: { L: 'Left', S: 'Straight on', R: 'Right' }[t] }, { L: '←', S: '↑', R: '→' }[t]),
                ),
              ),
            ),
          );
        }
        s.append(card);
      });
      const total = ctl.phases.reduce((a, p) => a + p.dur + ctl.yellow, 0);
      s.append(
        h(
          'div',
          { class: 'tp-btns' },
          btn('+ Phase', () => write([...copy(), { dur: 10, moves: [] }]), { small: true, disabled: ctl.phases.length >= 8 }),
          btn('Default timings', () => write(TP.defaultPhases(J), 2.5), { small: true }),
          h('span', { class: 'tp-row', style: 'margin:0 0 0 auto' }, 'Yellow', btn('−', () => write(copy(), clamp(ctl.yellow - 0.5, 1, 6)), { small: true }), `${ctl.yellow}s`, btn('+', () => write(copy(), clamp(ctl.yellow + 0.5, 1, 6)), { small: true })),
        ),
        h('p', { class: 'tp-text tp-text--dim', style: 'margin-top:6px' }, `Full cycle ${Math.round(total)} s.`),
      );
      return s;
    }

    function roadPanel(r) {
      const kind = r.access ? 'Site entrance' : r.bridge ? 'Bridge' : r.arterial ? 'Main road' : r.town ? 'Town street' : 'Country road';
      const parts = [head(kind, `${Math.round(r.len)} m · limit ${Math.round(r.speed * 1.6)} km/h · ${r.lanes > 1 ? 'two lanes each way' : 'one lane each way'}`)];
      parts.push(
        sec(
          'Traffic now',
          h('div', { class: 'tp-row' }, h('span', { class: 'tp-row__label tp-text--dim' }, 'Vehicles on it'), liveText(() => String(r.links.reduce((a, l) => a + l.vehicles.length, 0)))),
          h('div', { class: 'tp-row' }, h('span', { class: 'tp-row__label tp-text--dim' }, 'Average speed'), liveText(() => {
            let n = 0;
            let v = 0;
            for (const l of r.links) for (const x of l.vehicles) {
              n++;
              v += x.v;
            }
            return n ? `${Math.round(((v / n) / r.speed) * 100)}% of the limit` : '—';
          })),
        ),
      );
      if (!r.access) {
        parts.push(
          sec(
            'Upgrade',
            r.lanes > 1
              ? h('p', { class: 'tp-text tp-text--dim' }, 'Already two lanes each way.')
              : h('div', {}, h('p', { class: 'tp-text tp-text--dim' }, 'Two lanes each way: twice the room for queues, and turning traffic can use its own lane.'), btn(`Widen ${fmt(widenCost(r))}`, () => widenRoad(r), { primary: true })),
          ),
        );
      }
      return parts;
    }

    function projectsPanel() {
      const parts = [head('Road projects', 'Planned links the council will build for a price')];
      if (!world.projects.length) parts.push(h('p', { class: 'tp-text tp-text--dim' }, 'Nothing planned for this town.'));
      for (const p of world.projects) {
        const done = S.projects.includes(p.id);
        const d = districtName(world.nodes[p.edges[0][0]].district);
        parts.push(
          h(
            'div',
            { class: 'tp-list-item' },
            h('div', { class: 'tp-list-item__main' }, h('b', {}, `${p.kind === 'bridge' ? 'New bridge' : 'Bypass'} near ${d}`), h('small', {}, p.kind === 'bridge' ? 'A second way over the river.' : `Saves a ${p.ratio}× detour.`)),
            btn('Show', () => flyTo(p.x, p.y, 0.9), { small: true }),
            done ? h('span', { class: 'tp-text--dim' }, 'Built') : btn(fmt(p.cost), () => buildProject(p), { small: true, primary: true }),
          ),
        );
      }
      return parts;
    }

    function fleetPanel() {
      const parts = [head('Fleet', `${routes.reduce((a, r) => a + r.trucks.length, 0)} trucks on ${routes.length} routes`)];
      for (const model of MODEL_ORDER) {
        const m = MODELS[model];
        const n = routes.reduce((a, r) => a + r.trucks.filter((t) => t.model === model).length, 0);
        parts.push(
          h(
            'div',
            { class: 'tp-list-item' },
            h('div', { class: 'tp-list-item__main' }, h('b', {}, `${m.name} (${n} in use)`), h('small', {}, `Carries ${m.cap} · ${fmt(m.price)} · upkeep ${fmt(m.upkeep)}/min. ${m.text}`)),
            S.licences[model] ? h('span', { class: 'tp-text--dim' }, 'Licensed') : btn(`Licence ${fmt(m.licence)}`, () => {
              if (!spend(m.licence)) return;
              S.licences[model] = true;
              toast(`${m.name} licence bought. Buy them from any route.`);
              afterChange();
            }, { small: true, primary: true }),
          ),
        );
      }
      parts.push(sec(null, h('p', { class: 'tp-text tp-text--dim' }, `Selling a truck returns ${SELL_BACK * 100}% of its price.`)));
      return parts;
    }

    // ================================================================ contract card, top bar, drawer
    let lastContractKey = '';
    function renderContract(force) {
      if (!world) return;
      const c = contractAt(S.contract);
      const key = `${S.contract}`;
      const goals = Object.entries(c.goods);
      if (force || key !== lastContractKey) {
        lastContractKey = key;
        const title = c.unlocks ? `Open up ${districtName(c.unlocks)}` : `Growth goal ${c.growth}`;
        contractEl.replaceChildren(
          h('p', { class: 'tp-contract__kicker' }, c.unlocks ? `Regional goal ${c.index + 1} of ${unlockCount()}` : 'Every district is open'),
          h('p', { class: 'tp-contract__title' }, title),
          ...goals.map(([gd, n]) =>
            h(
              'div',
              { class: 'tp-goal', 'data-good': gd },
              swatch(gd),
              h('span', {}, `${GOODS[gd].name}`),
              h('span', { class: 'tp-goal__num' }, `0 / ${n}`),
              h('div', { class: 'tp-goal__bar' }, h('div', { class: 'tp-goal__fill', style: 'width:0%' })),
            ),
          ),
          h('p', { class: 'tp-contract__hold' }),
        );
      }
      for (const [gd, n] of goals) {
        const el = contractEl.querySelector(`[data-good="${gd}"]`);
        const r = rate(gd);
        el.classList.toggle('is-met', r >= n);
        el.querySelector('.tp-goal__num').textContent = `${fmt1(r)} / ${n} a min`;
        el.querySelector('.tp-goal__fill').style.width = `${clamp(r / n, 0, 1) * 100}%`;
      }
      const hold = contractEl.querySelector('.tp-contract__hold');
      hold.classList.toggle('is-on', S.hold > 0);
      hold.textContent = S.hold > 0 ? `All met! Hold for ${Math.ceil(HOLD - S.hold)} s more…` : `Deliver every rate at once for ${HOLD} s. Reward ${fmt(c.bonus)}.`;
    }

    function renderTop() {
      topCash.textContent = fmt(S.cash);
      topCash.classList.toggle('is-neg', S.cash < 0);
      let income = 0;
      let upkeep = 0;
      for (const r of routes) {
        const st = routeStats(r);
        income += st.income;
        upkeep += st.upkeep;
      }
      const net = income - upkeep;
      topRate.textContent = `${net >= 0 ? '+' : ''}${fmt(net)}/min`;
      topRate.classList.toggle('is-up', net > 0);
      topRate.classList.toggle('is-down', net < 0);
      const hours = sim.clock();
      const day = Math.floor((6.5 + sim.time / 25) / 24) + 1;
      topClock.textContent = `Day ${day} · ${String(Math.floor(hours)).padStart(2, '0')}:${String(Math.floor((hours % 1) * 60)).padStart(2, '0')}`;
      speedBtns.forEach((b, i) => b.setAttribute('aria-pressed', String((paused ? 0 : speed) === [0, 1, 2, 4][i])));
    }

    const rowEls = new Map();
    function renderDrawer(force) {
      if (drawer.hidden && !force) return;
      overviewBtn.setAttribute('aria-pressed', String(!drawer.hidden));
      if (!world) return;
      if (force) {
        rowEls.clear();
        if (!routes.length) {
          drawerTable.replaceChildren(h('p', { class: 'tp-empty' }, 'No routes yet. Pick the truck tool (2) and click a forest or farm to start one.'));
        } else {
          const tbody = h('tbody');
          for (const r of routes) {
            const cells = {};
            const td = (k, cls) => (cells[k] = h('td', { class: cls || '' }));
            const tr = h(
              'tr',
              { class: selected && selected.route === r ? 'is-sel' : '' },
              h('td', {}, swatch(r.good), ' ', `${r.from.name} → ${r.to.name}`),
              td('fleet'),
              td('rate'),
              td('income'),
              td('upkeep'),
              td('profit'),
              td('per'),
              h(
                'td',
                {},
                h(
                  'div',
                  { class: 'tp-btns' },
                  btn('Show', () => {
                    select({ kind: 'route', route: r });
                    flyTo((r.from.x + r.to.x) / 2, (r.from.y + r.to.y) / 2);
                  }, { small: true }),
                  btn('Buy', () => buyTruck(r, bestModel(r)), { small: true, title: 'Buy another of its usual truck' }),
                  btn('Sell', () => sellTruck(r), { small: true, disabled: !r.trucks.length }),
                ),
              ),
            );
            rowEls.set(r, cells);
            tbody.append(tr);
          }
          drawerTable.replaceChildren(
            h(
              'table',
              { class: 'tp-table' },
              h('thead', {}, h('tr', {}, ['Route', 'Fleet', 'Units/min', 'Income/min', 'Upkeep/min', 'Profit/min', 'Per truck', ''].map((t) => h('th', {}, t)))),
              tbody,
            ),
          );
        }
      }
      for (const [r, c] of rowEls) {
        const st = routeStats(r);
        const counts = MODEL_ORDER.map((m) => [m, r.trucks.filter((t) => t.model === m).length]).filter(([, n]) => n);
        c.fleet.textContent = counts.map(([m, n]) => `${n} ${MODELS[m].name.toLowerCase()}${n > 1 ? 's' : ''}`).join(', ') || 'none';
        c.rate.textContent = st.rate;
        c.income.textContent = fmt(st.income);
        c.upkeep.textContent = fmt(st.upkeep);
        c.profit.textContent = fmt(st.profit);
        c.profit.className = st.profit < 0 ? 'is-neg' : 'is-pos';
        c.per.textContent = r.trucks.length ? fmt(st.profit / r.trucks.length) : '—';
      }
      drawGraph();
      alertList.replaceChildren(
        ...(alerts.length ? alerts : [{ text: 'All quiet.', kind: '' }]).map((a) =>
          h('li', { class: a.kind ? `is-${a.kind}` : '', onclick: () => a.at && flyTo(a.at.x, a.at.y, Math.max(cam.z, 0.9)) }, a.text),
        ),
      );
    }
    const bestModel = (r) => {
      const counts = {};
      for (const t of r.trucks) counts[t.model] = (counts[t.model] || 0) + 1;
      return Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || 'van';
    };
    function toggleDrawer() {
      drawer.hidden = !drawer.hidden;
      renderDrawer(true);
    }
    function drawGraph() {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const w = graph.clientWidth;
      const hh = graph.clientHeight;
      if (!w || !hh) return;
      if (graph.width !== Math.round(w * ratio)) {
        graph.width = Math.round(w * ratio);
        graph.height = Math.round(hh * ratio);
      }
      const c = graph.getContext('2d');
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      c.clearRect(0, 0, w, hh);
      const data = S.hist.concat([Math.round(S.cash)]);
      if (data.length < 2) return;
      let lo = Math.min(0, ...data);
      let hi = Math.max(...data);
      if (hi - lo < 100) hi = lo + 100;
      const X = (i) => 4 + (i / (data.length - 1)) * (w - 8);
      const Y = (v) => hh - 6 - ((v - lo) / (hi - lo)) * (hh - 22);
      if (lo < 0) {
        c.strokeStyle = 'rgba(255,107,107,0.5)';
        c.beginPath();
        c.moveTo(0, Y(0));
        c.lineTo(w, Y(0));
        c.stroke();
      }
      c.beginPath();
      data.forEach((v, i) => (i ? c.lineTo(X(i), Y(v)) : c.moveTo(X(i), Y(v))));
      c.strokeStyle = '#ffc94a';
      c.lineWidth = 2;
      c.stroke();
      c.lineTo(X(data.length - 1), hh);
      c.lineTo(X(0), hh);
      c.fillStyle = 'rgba(255,201,74,0.12)';
      c.fill();
      c.fillStyle = '#9aa7b8';
      c.font = '11px system-ui, sans-serif';
      c.fillText(fmt(hi), 6, 12);
    }

    function computeAlerts() {
      const list = [];
      if (S.cash < 0) list.push({ kind: 'bad', text: 'You’re in the red. Sell trucks that lose money, or let profits catch up.' });
      for (const site of sites) {
        if (site.district >= S.unlocked) continue;
        const from = routes.filter((r) => r.from === site);
        const to = routes.filter((r) => r.to === site);
        if (site.spec.out && from.length && site.out >= capOf(site) - 0.5) list.push({ kind: 'warn', at: site, text: `${site.name}: storage full. Add trucks to its routes or upgrade storage.` });
        if (site.kind === 'factory' && from.length) {
          for (const gd of Object.keys(site.spec.in)) {
            if (!routes.some((r) => r.to === site && r.good === gd)) list.push({ kind: 'warn', at: site, text: `${site.name} has no ${GOODS[gd].name.toLowerCase()} coming in.` });
          }
        }
        if (site.kind === 'factory' && to.length && site.bays.some((t) => t.mode === 'unload' && t.wait > 8)) list.push({ kind: 'warn', at: site, text: `${site.name}: input full, so deliveries are waiting. Move its goods on faster.` });
        if (sim.time - site.refused < 4) list.push({ kind: 'bad', at: site, text: `Trucks are queuing outside ${site.name}. Add loading bays.` });
      }
      for (const J of sim.net.junctionList) {
        const q = queueAt(J);
        if (q.n >= 5 && q.wait > 30) list.push({ kind: 'bad', at: J, text: `Jam at a junction in ${districtName(world.nodes[J.node].district)}: ${q.n} waiting, up to ${Math.round(q.wait)} s.` });
      }
      for (const r of routes) {
        if (r.trucks.length && sim.time - (r.born || 0) > 90 && routeStats(r).profit < 0) list.push({ kind: 'warn', at: r.to, text: `${routeName(r)} is losing money.` });
      }
      alerts = list.slice(0, 30);
      alertBadge.hidden = !list.some((a) => a.kind === 'bad');
      alertBadge.textContent = String(list.filter((a) => a.kind === 'bad').length);
    }

    // ================================================================ tools and modes
    function setTool(id) {
      tool = id;
      picking = null;
      refreshTools();
    }
    function refreshTools() {
      for (const [id, b] of Object.entries(toolBtns)) b.setAttribute('aria-pressed', String(id === tool));
      const t = TOOLS.find((x) => x.id === tool);
      let text = '';
      if (picking) text = `Pick where the ${GOODS[picking.from.spec.out].name.toLowerCase()} should go (a lit-up site). Esc to cancel.`;
      else if (tool === 'route') text = 'Click a site that has goods to send.';
      else if (tool !== 'select') text = `${t.name}: ${t.text} Esc to stop.`;
      hint.textContent = text;
      hint.hidden = !text;
      canvas.style.cursor = tool === 'select' && !picking ? '' : 'crosshair';
    }
    function startPicking(site) {
      if (site.district >= S.unlocked || !site.spec.out) return;
      tool = 'route';
      picking = { from: site };
      refreshTools();
      const n = sites.filter((s) => s !== site && s.district < S.unlocked && siteAccepts(s, site.spec.out)).length;
      if (!n) toast('Nowhere open buys that yet.');
    }
    function setSpeed(v) {
      if (v === 0) paused = !paused;
      else {
        speed = v;
        paused = false;
      }
      renderTop();
    }
    function toggleView(k) {
      overlayMode[k] = !overlayMode[k];
      flowBtn.setAttribute('aria-pressed', String(overlayMode.flow));
      jamBtn.setAttribute('aria-pressed', String(overlayMode.jam));
    }
    function toast(text, ms = 2000) {
      // One message at a time: a new one replaces whatever is still showing.
      for (const el of ui.querySelectorAll(':scope > .kit-toast')) el.remove();
      kit.toast(ui, text, ms);
    }

    // ================================================================ hit testing
    function siteAt(x, y) {
      for (const s of sites) {
        const dx = x - s.x;
        const dy = y - s.y;
        const c = Math.cos(-s.angle);
        const sn = Math.sin(-s.angle);
        const lx = dx * c - dy * sn;
        const ly = dx * sn + dy * c;
        if (Math.abs(lx) < s.d / 2 + 6 && Math.abs(ly) < s.w / 2 + 6) return s;
      }
      return null;
    }
    function junctionAt(x, y) {
      let best = null;
      for (const J of sim.net.junctionList) {
        const d = Math.hypot(J.x - x, J.y - y);
        if (d < J.R + 9 && (!best || d < best.d)) best = { J, d };
      }
      return best && best.J;
    }
    function roadAt(x, y, maxD = 11) {
      let best = null;
      for (const r of sim.net.roads) {
        const pts = r.pl.pts;
        const pad = maxD + 20;
        if (x < r.bx0 - pad || x > r.bx1 + pad || y < r.by0 - pad || y > r.by1 + pad) continue;
        for (let i = 0; i < pts.length - 1; i++) {
          const d = TP.segDist(x, y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
          if (d < maxD * (r.lanes > 1 ? 1.6 : 1) && (!best || d < best.d)) best = { r, d };
        }
      }
      return best && best.r;
    }
    /** The approach (incoming link) nearest a point just before a junction. */
    function approachAt(x, y) {
      const r = roadAt(x, y, 14);
      if (!r) return null;
      let best = null;
      for (const link of r.links) {
        if (!link.toJ) continue;
        const end = TP.linkPos(link, link.L, 0, {});
        const d = Math.hypot(end.x - x, end.y - y);
        if (!best || d < best.d) best = { link, d };
      }
      return best && best.d < 120 ? best.link : null;
    }
    function armAt(J, x, y) {
      const ang = Math.atan2(y - J.y, x - J.x);
      let best = null;
      for (const a of J.arms) {
        const d = Math.abs(Math.atan2(Math.sin(a.angle - ang), Math.cos(a.angle - ang)));
        if (!best || d < best.d) best = { a, d };
      }
      return best && best.a;
    }
    function truckAt(x, y) {
      let best = null;
      const p = {};
      for (const v of sim.vehicles) {
        if (!v.owner) continue;
        sim.posOf(v, p);
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < 10 && (!best || d < best.d)) best = { v, d };
      }
      return best && best.v;
    }
    function projectAt(x, y) {
      for (const p of world.projects) {
        if (S.projects.includes(p.id)) continue;
        for (const [a, b] of p.edges) {
          const A = world.nodes[a];
          const B = world.nodes[b];
          if (TP.segDist(x, y, A.x, A.y, B.x, B.y) < 12) return p;
        }
      }
      return null;
    }

    function clickWorld(x, y) {
      if (picking) {
        const s = siteAt(x, y);
        if (s && s !== picking.from && s.district < S.unlocked && siteAccepts(s, picking.from.spec.out)) {
          const r = createRoute(picking.from, s);
          picking = null;
          tool = 'select';
          refreshTools();
          if (r) select({ kind: 'route', route: r });
        } else if (s && s !== picking.from) toast(s.district >= S.unlocked ? `${s.name} is locked.` : `${s.name} doesn’t buy ${GOODS[picking.from.spec.out].name.toLowerCase()}.`);
        return;
      }
      if (tool === 'route') {
        const s = siteAt(x, y);
        if (s && s.spec.out && s.district < S.unlocked) startPicking(s);
        else if (s) toast(s.district >= S.unlocked ? `${s.name} is locked.` : `${s.name} has nothing to send. Pick a forest, farm, mine, pit or factory.`);
        return;
      }
      if (tool === 'signs' || tool === 'lights' || tool === 'roundabout') {
        const J = junctionAt(x, y) || (roadAt(x, y) && nearestJunctionOfRoad(roadAt(x, y), x, y));
        if (!J) return;
        if (tool === 'signs') cycleSign(J, armAt(J, x, y));
        else convertJunction(J, tool);
        select({ kind: 'junction', node: J.node });
        return;
      }
      if (tool === 'lane') {
        const link = approachAt(x, y);
        if (link) {
          togglePocket(link);
          select({ kind: 'junction', node: link.to });
        }
        return;
      }
      if (tool === 'widen') {
        const r = roadAt(x, y);
        if (r) {
          select({ kind: 'road', id: r.id });
          widenRoad(r);
        }
        return;
      }
      const s = siteAt(x, y);
      if (s) return select({ kind: 'site', id: s.id });
      const v = truckAt(x, y);
      if (v) return select({ kind: 'route', route: v.owner.route });
      const J = junctionAt(x, y);
      if (J) return select({ kind: 'junction', node: J.node });
      const p = projectAt(x, y);
      if (p) return select({ kind: 'projects' });
      const r = roadAt(x, y);
      if (r) return select({ kind: 'road', id: r.id });
      select(null);
    }
    function nearestJunctionOfRoad(r, x, y) {
      const ends = [r.a, r.b].map((id) => sim.net.junctions.get(id)).filter(Boolean);
      ends.sort((p, q) => Math.hypot(p.x - x, p.y - y) - Math.hypot(q.x - x, q.y - y));
      return ends[0] && Math.hypot(ends[0].x - x, ends[0].y - y) < 90 ? ends[0] : null;
    }

    // ================================================================ camera and input
    let cw = 1;
    let ch = 1;
    let dpr = 1;
    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      cw = Math.max(1, ui.clientWidth);
      ch = Math.max(1, ui.clientHeight);
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
      if (world) clampCam();
    }
    const ro = new ResizeObserver(resize);
    ro.observe(ui);
    signal.addEventListener('abort', () => ro.disconnect());
    resize();
    const toWorld = (sx, sy) => ({ x: (sx - cw / 2) / cam.z + cam.x, y: (sy - ch / 2) / cam.z + cam.y });
    const toScreen = (x, y) => ({ x: (x - cam.x) * cam.z + cw / 2, y: (y - cam.y) * cam.z + ch / 2 });
    function zoomAt(f, sx = cw / 2, sy = ch / 2) {
      const before = toWorld(sx, sy);
      cam.z = clamp(cam.z * f, minZoom(), 4);
      cam.x = before.x - (sx - cw / 2) / cam.z;
      cam.y = before.y - (sy - ch / 2) / cam.z;
      clampCam();
      flight = null;
    }
    let flight = null;
    function flyTo(x, y, z) {
      flight = { x, y, z: z || cam.z, t: 0, from: { ...cam } };
    }

    const pointers = new Map();
    let drag = null;
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        canvas.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
        if (pointers.size === 1) drag = { x: e.offsetX, y: e.offsetY, cx: cam.x, cy: cam.y, moved: false, button: e.button };
        else if (pointers.size === 2) {
          const [a, b] = [...pointers.values()];
          drag = { pinch: Math.hypot(a.x - b.x, a.y - b.y), z: cam.z, moved: true };
        }
      },
      { signal },
    );
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
        if (drag && drag.pinch && pointers.size === 2) {
          const [a, b] = [...pointers.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          const target = clamp((drag.z * d) / drag.pinch, minZoom(), 4);
          zoomAt(target / cam.z, (a.x + b.x) / 2, (a.y + b.y) / 2);
          return;
        }
        if (drag && pointers.size === 1) {
          const dx = e.offsetX - drag.x;
          const dy = e.offsetY - drag.y;
          if (!drag.moved && Math.hypot(dx, dy) > 5) drag.moved = true;
          if (drag.moved) {
            cam.x = drag.cx - dx / cam.z;
            cam.y = drag.cy - dy / cam.z;
            clampCam();
            flight = null;
            canvas.style.cursor = 'grabbing';
          }
          return;
        }
        hoverAt(e.offsetX, e.offsetY);
      },
      { signal },
    );
    const endPointer = (e) => {
      pointers.delete(e.pointerId);
      if (drag && !drag.moved && !drag.pinch && drag.button === 0 && world) {
        const p = toWorld(e.offsetX, e.offsetY);
        clickWorld(p.x, p.y);
      }
      if (pointers.size === 0) {
        drag = null;
        refreshTools();
      }
    };
    canvas.addEventListener('pointerup', endPointer, { signal });
    canvas.addEventListener('pointercancel', (e) => pointers.delete(e.pointerId) && pointers.size === 0 && (drag = null), { signal });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        zoomAt(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY);
      },
      { signal, passive: false },
    );
    canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (picking || tool !== 'select') setTool('select');
    }, { signal });
    let hover = null;
    function hoverAt(sx, sy) {
      if (!world) return;
      const p = toWorld(sx, sy);
      const s = siteAt(p.x, p.y);
      hover = s ? { site: s } : null;
      if (!hover && (tool === 'signs' || tool === 'lights' || tool === 'roundabout')) {
        const J = junctionAt(p.x, p.y);
        if (J) hover = { J, arm: tool === 'signs' ? armAt(J, p.x, p.y) : null };
      }
      if (!hover && tool === 'lane') {
        const link = approachAt(p.x, p.y);
        if (link) hover = { link };
      }
      if (!hover && tool === 'widen') {
        const r = roadAt(p.x, p.y);
        if (r) hover = { road: r };
      }
    }

    const keys = kit.keyboard(signal, (e) => {
      if (!world || overlay.visible) return;
      if (e.code === 'Escape') {
        if (picking || tool !== 'select') setTool('select');
        else if (selected) select(null);
        else if (!drawer.hidden) toggleDrawer();
        else openMenu();
        return;
      }
      if (e.code === 'Space') return setSpeed(0);
      const t = TOOLS.find((x) => `Digit${x.key}` === e.code);
      if (t) return setTool(t.id);
      if (e.code === 'KeyO') return toggleDrawer();
      if (e.code === 'KeyP') return toggleSelect({ kind: 'projects' });
      if (e.code === 'KeyF') return toggleSelect({ kind: 'fleet' });
      if (e.code === 'Equal' || e.code === 'NumpadAdd') zoomAt(1.25);
      if (e.code === 'Minus' || e.code === 'NumpadSubtract') zoomAt(0.8);
    });

    // ================================================================ rendering: baked terrain
    function bakeTerrain() {
      const { W, H } = world;
      const b = Math.min(1, 2400 / Math.max(W, H));
      const c = document.createElement('canvas');
      c.width = Math.ceil(W * b);
      c.height = Math.ceil(H * b);
      const t = c.getContext('2d');
      t.scale(b, b);
      t.fillStyle = '#a9bd8d';
      t.fillRect(0, 0, W, H);
      const rand = TP.mulberry32(world.seed + 77);
      // Fields in the countryside
      const fieldCols = ['#b8c78e', '#9fb57a', '#c6c88c', '#97ad76', '#b2bd7f'];
      for (let i = 0; i < (W * H) / 26000; i++) {
        const x = rand() * W;
        const y = rand() * H;
        if (world.density(x, y) > 0.22 || world.riverDist(x, y) < (world.river ? world.river.width / 2 + 25 : 0)) continue;
        t.save();
        t.translate(x, y);
        t.rotate(world.noise(x / 900, y / 900) * 1.2);
        t.fillStyle = fieldCols[Math.floor(rand() * fieldCols.length)];
        t.globalAlpha = 0.55;
        const fw = 70 + rand() * 90;
        const fh = 50 + rand() * 60;
        t.fillRect(-fw / 2, -fh / 2, fw, fh);
        t.restore();
      }
      // Towns: paved-ish ground
      for (const core of world.cores) {
        const gr = t.createRadialGradient(core.x, core.y, 0, core.x, core.y, core.r * 1.35);
        gr.addColorStop(0, 'rgba(196,190,170,0.75)');
        gr.addColorStop(0.6, 'rgba(190,188,165,0.4)');
        gr.addColorStop(1, 'rgba(190,188,165,0)');
        t.fillStyle = gr;
        t.beginPath();
        t.arc(core.x, core.y, core.r * 1.35, 0, Math.PI * 2);
        t.fill();
      }
      // River
      if (world.river) {
        const pts = world.river.pts;
        const path = new Path2D();
        pts.forEach((p, i) => (i ? path.lineTo(p.x, p.y) : path.moveTo(p.x, p.y)));
        t.lineCap = 'round';
        t.lineJoin = 'round';
        t.strokeStyle = '#c8bf98';
        t.lineWidth = world.river.width + 14;
        t.stroke(path);
        t.strokeStyle = '#5b9bcb';
        t.lineWidth = world.river.width;
        t.stroke(path);
        t.strokeStyle = 'rgba(140,195,230,0.55)';
        t.lineWidth = world.river.width * 0.35;
        t.stroke(path);
      }
      // Trees
      const tr = world.trees;
      for (let i = 0; i < tr.length; i += 4) {
        t.fillStyle = 'rgba(40,60,30,0.25)';
        t.beginPath();
        t.arc(tr[i] + 2, tr[i + 1] + 2.5, tr[i + 2], 0, Math.PI * 2);
        t.fill();
      }
      const treeCols = ['#4f7a3e', '#5f8c48', '#456e37'];
      for (let i = 0; i < tr.length; i += 4) {
        t.fillStyle = treeCols[tr[i + 3]];
        t.beginPath();
        t.arc(tr[i], tr[i + 1], tr[i + 2], 0, Math.PI * 2);
        t.fill();
      }
      // Houses
      drawHouses(t, 0, world.houses.length);
      return { canvas: c, b };
    }
    function drawHouses(t, from, to, list) {
      const hs = world.houses;
      const idx = list || null;
      const n = idx ? idx.length : (to - from) / 6;
      for (let k = 0; k < n; k++) {
        const i = idx ? idx[k] : from + k * 6;
        const [wall, roof] = HOUSE_COLORS[hs[i + 5]];
        const x = hs[i];
        const y = hs[i + 1];
        const w = hs[i + 2];
        const hh = hs[i + 3];
        const a = hs[i + 4];
        const c = Math.cos(a);
        const s = Math.sin(a);
        t.save();
        t.transform(c, s, -s, c, x, y);
        t.fillStyle = 'rgba(30,30,30,0.22)';
        t.fillRect(-w / 2 + 1.5, -hh / 2 + 2, w, hh);
        t.fillStyle = wall;
        t.fillRect(-w / 2, -hh / 2, w, hh);
        t.fillStyle = roof;
        t.fillRect(-w / 2, -hh / 2, w, hh / 2);
        t.restore();
      }
    }
    function indexHouses() {
      const cell = 200;
      const grid = new Map();
      const hs = world.houses;
      for (let i = 0; i < hs.length; i += 6) {
        const k = `${Math.floor(hs[i] / cell)},${Math.floor(hs[i + 1] / cell)}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(i);
      }
      return { cell, grid };
    }

    // Road paths in world units, rebuilt when the network changes.
    function buildRoadPaths() {
      for (const r of sim.net.roads) {
        const p = new Path2D();
        r.pl.pts.forEach((pt, i) => (i ? p.lineTo(pt.x, pt.y) : p.moveTo(pt.x, pt.y)));
        r.path = p;
        let x0 = Infinity;
        let y0 = Infinity;
        let x1 = -Infinity;
        let y1 = -Infinity;
        for (const pt of r.pl.pts) {
          x0 = Math.min(x0, pt.x);
          y0 = Math.min(y0, pt.y);
          x1 = Math.max(x1, pt.x);
          y1 = Math.max(y1, pt.y);
        }
        Object.assign(r, { bx0: x0, by0: y0, bx1: x1, by1: y1 });
      }
      for (const link of sim.net.links) {
        // The lane as a path (for overlays) and the extra pocket lane, if any.
        const lp = new Path2D();
        const tmp = {};
        const steps = Math.max(2, Math.ceil(link.L / 10));
        for (let k = 0; k <= steps; k++) {
          TP.linkPos(link, (link.L * k) / steps, 0, tmp);
          if (k) lp.lineTo(tmp.x, tmp.y);
          else lp.moveTo(tmp.x, tmp.y);
        }
        link.path = lp;
        link.pocketPath = null;
        if (link.pocket && link.pocket < link.L) {
          const pp = new Path2D();
          const start = link.L - link.pocket;
          for (let k = 0; k <= 8; k++) {
            const s = start + (link.pocket * k) / 8;
            TP.linkPos(link, s, TP.pocketLat(link, s, 1), tmp);
            if (k) pp.lineTo(tmp.x, tmp.y);
            else pp.moveTo(tmp.x, tmp.y);
          }
          link.pocketPath = pp;
        }
      }
      for (const J of sim.net.junctionList) {
        for (const mv of J.movements) {
          const p = new Path2D();
          mv.pl.pts.forEach((pt, i) => (i ? p.lineTo(pt.x, pt.y) : p.moveTo(pt.x, pt.y)));
          mv.path = p;
        }
      }
    }

    // ================================================================ rendering: frame
    const nightOf = (hr) => {
      if (hr >= 21 || hr < 4.5) return 1;
      if (hr >= 19) return (hr - 19) / 2;
      if (hr < 6.5) return 1 - (hr - 4.5) / 2;
      return 0;
    };
    const tmpP = {};
    function draw() {
      const k = dpr * cam.z;
      const ox = dpr * (cw / 2 - cam.x * cam.z);
      const oy = dpr * (ch / 2 - cam.y * cam.z);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = '#8fa676';
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.setTransform(k, 0, 0, k, ox, oy);
      const view = { x0: cam.x - cw / 2 / cam.z, y0: cam.y - ch / 2 / cam.z, x1: cam.x + cw / 2 / cam.z, y1: cam.y + ch / 2 / cam.z };
      const inView = (x0, y0, x1, y1, pad = 40) => x1 > view.x0 - pad && x0 < view.x1 + pad && y1 > view.y0 - pad && y0 < view.y1 + pad;
      g.imageSmoothingEnabled = true;
      g.drawImage(terrain.canvas, 0, 0, world.W, world.H);
      if (cam.z > 1.3) {
        // Sharp houses when zoomed in
        const { cell, grid } = houseGrid;
        const list = [];
        for (let gx = Math.floor(view.x0 / cell) - 1; gx <= Math.floor(view.x1 / cell); gx++) for (let gy = Math.floor(view.y0 / cell) - 1; gy <= Math.floor(view.y1 / cell); gy++) for (const i of grid.get(`${gx},${gy}`) || []) list.push(i);
        drawHouses(g, 0, 0, list);
      }
      const roads = sim.net.roads.filter((r) => inView(r.bx0, r.by0, r.bx1, r.by1));
      // Planned projects (dashed)
      g.lineCap = 'round';
      g.lineJoin = 'round';
      for (const p of world.projects) {
        if (S.projects.includes(p.id)) continue;
        g.setLineDash([10, 8]);
        g.strokeStyle = p.kind === 'bridge' ? 'rgba(40,70,140,0.75)' : 'rgba(120,80,30,0.7)';
        g.lineWidth = 5;
        g.beginPath();
        for (const [a, b] of p.edges) {
          g.moveTo(world.nodes[a].x, world.nodes[a].y);
          g.lineTo(world.nodes[b].x, world.nodes[b].y);
        }
        g.stroke();
        g.setLineDash([]);
      }
      // Bridges' decks
      for (const r of roads) {
        if (!r.bridge) continue;
        g.strokeStyle = '#8c8577';
        g.lineWidth = TP.LW * 2 * r.lanes + 12;
        g.stroke(r.path);
        g.strokeStyle = '#c9c2b2';
        g.lineWidth = TP.LW * 2 * r.lanes + 8;
        g.stroke(r.path);
      }
      // Road edge then surface
      g.strokeStyle = '#4c5158';
      for (const r of roads) {
        g.lineWidth = TP.LW * 2 * r.lanes + 3;
        g.stroke(r.path);
      }
      for (const link of sim.net.links) {
        if (!link.pocketPath) continue;
        g.lineWidth = TP.LW + 3;
        g.stroke(link.pocketPath);
      }
      for (const J of sim.net.junctionList) {
        if (!inView(J.x, J.y, J.x, J.y)) continue;
        if (J.control.type === 'roundabout') {
          g.lineWidth = 17;
          g.beginPath();
          g.arc(J.x, J.y, TP.RB_RING, 0, Math.PI * 2);
          g.stroke();
        } else {
          g.fillStyle = '#4c5158';
          g.beginPath();
          g.arc(J.x, J.y, J.R + 1.5, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.strokeStyle = '#72777e';
      for (const r of roads) {
        g.strokeStyle = r.access ? '#7d7f83' : '#72777e';
        g.lineWidth = TP.LW * 2 * r.lanes;
        g.stroke(r.path);
      }
      g.strokeStyle = '#72777e';
      for (const link of sim.net.links) {
        if (!link.pocketPath) continue;
        g.lineWidth = TP.LW;
        g.stroke(link.pocketPath);
      }
      for (const J of sim.net.junctionList) {
        if (!inView(J.x, J.y, J.x, J.y)) continue;
        if (J.control.type === 'roundabout') {
          g.strokeStyle = '#72777e';
          g.lineWidth = 14;
          g.beginPath();
          g.arc(J.x, J.y, TP.RB_RING, 0, Math.PI * 2);
          g.stroke();
          g.fillStyle = '#7fa463';
          g.strokeStyle = '#e7e2d3';
          g.lineWidth = 1.5;
          g.beginPath();
          g.arc(J.x, J.y, TP.RB_RING - 8.5, 0, Math.PI * 2);
          g.fill();
          g.stroke();
        } else {
          g.fillStyle = '#72777e';
          g.beginPath();
          g.arc(J.x, J.y, J.R, 0, Math.PI * 2);
          g.fill();
        }
      }
      // Markings
      if (cam.z > 0.75) {
        g.strokeStyle = 'rgba(240,236,220,0.7)';
        g.lineWidth = 0.8;
        g.setLineDash([6, 7]);
        for (const r of roads) {
          if (r.access) continue;
          g.save();
          // Centre line only between the junction boxes
          g.lineDashOffset = 0;
          g.stroke(r.path);
          g.restore();
        }
        g.setLineDash([3, 4]);
        for (const r of roads) {
          if (r.lanes < 2) continue;
          for (const link of r.links) {
            const tmp = {};
            g.beginPath();
            const steps = Math.max(2, Math.ceil(link.L / 10));
            for (let i = 0; i <= steps; i++) {
              TP.linkPos(link, (link.L * i) / steps, TP.LW / 2, tmp);
              if (i) g.lineTo(tmp.x, tmp.y);
              else g.moveTo(tmp.x, tmp.y);
            }
            g.stroke();
          }
        }
        g.setLineDash([]);
        // Stop lines
        g.strokeStyle = 'rgba(245,245,240,0.85)';
        g.lineWidth = 1.4;
        for (const J of sim.net.junctionList) {
          if (!inView(J.x, J.y, J.x, J.y) || J.control.type === 'roundabout') continue;
          for (const arm of J.arms) {
            const link = arm.inLink;
            TP.linkPos(link, link.L, 0, tmpP);
            const nx = -Math.sin(tmpP.ang);
            const ny = Math.cos(tmpP.ang);
            const w = link.pocket ? TP.LW * 2 : TP.LW;
            g.beginPath();
            g.moveTo(tmpP.x - nx * (TP.LW / 2), tmpP.y - ny * (TP.LW / 2));
            g.lineTo(tmpP.x + nx * (w - TP.LW / 2), tmpP.y + ny * (w - TP.LW / 2));
            g.stroke();
          }
        }
      }
      // Hover highlights for tools
      if (hover && hover.road) {
        g.strokeStyle = 'rgba(255,201,74,0.55)';
        g.lineWidth = TP.LW * 4 + 6;
        g.stroke(hover.road.path);
      }
      if (hover && hover.link) {
        g.strokeStyle = 'rgba(255,201,74,0.8)';
        g.lineWidth = TP.LW;
        g.stroke(hover.link.path);
      }
      if (hover && hover.J) {
        g.strokeStyle = 'rgba(255,201,74,0.9)';
        g.lineWidth = 2.5;
        g.beginPath();
        g.arc(hover.J.x, hover.J.y, hover.J.R + 5, 0, Math.PI * 2);
        g.stroke();
        if (hover.arm) {
          g.lineWidth = TP.LW;
          g.stroke(hover.arm.inLink.path);
        }
      }
      // Congestion overlay
      if (overlayMode.jam) {
        for (const link of sim.net.links) {
          const r = link.road;
          if (!inView(r.bx0, r.by0, r.bx1, r.by1)) continue;
          let n = 0;
          let v = 0;
          for (const x of link.vehicles) {
            n++;
            v += x.v;
          }
          const occ = (n * 13) / (link.L * (link.pocket >= link.L ? 2 : 1));
          const slow = n ? 1 - v / n / link.speed : 0;
          const bad = clamp(Math.max(occ * 1.2, slow * Math.min(1, n / 3)), 0, 1);
          g.strokeStyle = bad < 0.5 ? `rgb(${Math.round(80 + bad * 2 * 175)},200,90)` : `rgb(255,${Math.round(200 - (bad - 0.5) * 2 * 160)},70)`;
          g.lineWidth = TP.LW * 0.9;
          g.stroke(link.path);
        }
      }
      // Selected route path
      if (selected && selected.kind === 'route' && routes.includes(selected.route)) drawRoutePath(selected.route);
      // Sites
      for (const s of sites) if (inView(s.x - 70, s.y - 70, s.x + 70, s.y + 70)) drawSite(s);
      // Vehicles
      drawVehicles(view, k, ox, oy);
      g.setTransform(k, 0, 0, k, ox, oy);
      // Signals and signs
      if (cam.z > 0.55) drawControls(inView);
      // Selected junction: its movements for the phase you're looking at
      if (selected && selected.kind === 'junction') {
        const J = sim.net.junctions.get(selected.node);
        if (J) drawJunctionSelection(J);
      }
      if (selected && selected.kind === 'road') {
        const r = sim.net.roads.find((x) => x.id === selected.id);
        if (r) {
          g.strokeStyle = 'rgba(255,201,74,0.6)';
          g.lineWidth = TP.LW * 2 * r.lanes + 8;
          g.stroke(r.path);
        }
      }
      // Goods flow overlay
      if (overlayMode.flow) drawFlow();
      // Night
      const night = nightOf(sim.clock());
      if (night > 0) {
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.fillStyle = `rgba(14,22,52,${0.42 * night})`;
        g.fillRect(0, 0, canvas.width, canvas.height);
        g.setTransform(k, 0, 0, k, ox, oy);
        drawHeadlights(view, night);
      }
      // Labels in screen space
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawLabels(inView);
    }

    function drawRoutePath(r) {
      const fromT = terminalOf(r.from);
      const toT = terminalOf(r.to);
      if (!fromT || !toT) return;
      if (!r.pathCache || sim.time - r.pathCache.t > 3 || r.pathCache.net !== sim.net) {
        const there = sim.route(fromT.outLink, toT.inLink) || [];
        const back = sim.route(toT.outLink, fromT.inLink) || [];
        r.pathCache = { t: sim.time, net: sim.net, links: [...there, ...back] };
      }
      g.strokeStyle = GOODS[r.good].color;
      g.globalAlpha = 0.85;
      g.lineWidth = TP.LW * 0.8;
      for (const l of r.pathCache.links) g.stroke(l.path);
      g.globalAlpha = 1;
    }

    function drawSite(s) {
      const locked = s.district >= S.unlocked;
      const c = Math.cos(s.angle);
      const sn = Math.sin(s.angle);
      g.save();
      g.transform(c, sn, -sn, c, s.x, s.y);
      if (locked) g.globalAlpha = 0.5;
      const hw = s.d / 2;
      const hh = s.w / 2;
      const type = s.type;
      // Ground
      const ground = { forest: '#5e7d45', farm: '#c9b866', mine: '#6f6a63', pit: '#d8c49a', market: '#c9c3b5', railyard: '#8d877c' }[type] || '#a8a69f';
      g.fillStyle = 'rgba(20,20,20,0.25)';
      g.fillRect(-hw + 2, -hh + 3, s.d, s.w);
      g.fillStyle = ground;
      g.fillRect(-hw, -hh, s.d, s.w);
      g.strokeStyle = 'rgba(40,40,40,0.55)';
      g.lineWidth = 1.2;
      g.strokeRect(-hw, -hh, s.d, s.w);
      // Yard strip by the gate (local -x side)
      g.fillStyle = 'rgba(120,122,126,0.9)';
      g.fillRect(-hw, -hh, Math.min(26, s.d * 0.4), s.w);
      g.strokeStyle = 'rgba(240,240,230,0.55)';
      g.lineWidth = 0.7;
      for (let i = 1; i < 4; i++) {
        g.beginPath();
        g.moveTo(-hw, -hh + (s.w * i) / 4);
        g.lineTo(-hw + Math.min(26, s.d * 0.4), -hh + (s.w * i) / 4);
        g.stroke();
      }
      const bx = -hw + Math.min(26, s.d * 0.4) + 4;
      const bw = hw - bx - 4;
      if (type === 'forest') {
        g.fillStyle = '#8b5a3c';
        for (let i = 0; i < 3; i++) g.fillRect(bx + 2, -hh + 6 + i * 6, bw * 0.45, 4);
        const cols = ['#2f5a2a', '#3c6b33', '#2a4f26'];
        for (let i = 0; i < 7; i++) {
          g.fillStyle = cols[i % 3];
          g.beginPath();
          g.arc(bx + bw * 0.55 + (i % 3) * 8, -hh + 10 + Math.floor(i / 3) * 12 + (i % 2) * 3, 6.5, 0, Math.PI * 2);
          g.fill();
        }
      } else if (type === 'farm') {
        for (let i = 0; i < 6; i++) {
          g.fillStyle = i % 2 ? '#b9a64f' : '#d9c776';
          g.fillRect(bx + bw * 0.35, -hh + (s.w * i) / 6, bw * 0.65, s.w / 6);
        }
        g.fillStyle = '#9b3d32';
        g.fillRect(bx, -hh + 6, bw * 0.3, s.w * 0.4);
        g.fillStyle = '#d9d2c5';
        g.beginPath();
        g.arc(bx + bw * 0.15, hh - 12, 6, 0, Math.PI * 2);
        g.fill();
      } else if (type === 'mine') {
        g.fillStyle = '#4a4540';
        g.beginPath();
        g.moveTo(bx + 2, hh - 4);
        g.lineTo(bx + bw * 0.5, -hh + 6);
        g.lineTo(bx + bw - 2, hh - 4);
        g.fill();
        g.fillStyle = '#b0503f';
        g.beginPath();
        g.arc(bx + bw * 0.3, hh - 10, 7, Math.PI, 0);
        g.fill();
        g.strokeStyle = '#2e2b28';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(bx + bw * 0.5, -hh + 6);
        g.lineTo(bx + bw * 0.5, hh - 12);
        g.stroke();
      } else if (type === 'pit') {
        g.fillStyle = '#c4a874';
        g.beginPath();
        g.ellipse(bx + bw * 0.55, 0, bw * 0.42, hh * 0.75, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#e8d6aa';
        g.beginPath();
        g.arc(bx + 8, -hh + 10, 6, Math.PI, 0);
        g.arc(bx + 10, hh - 6, 7, Math.PI, 0);
        g.fill();
      } else if (type === 'market') {
        g.fillStyle = '#e9e2d0';
        g.fillRect(bx, -hh + 4, bw, s.w - 8);
        for (let i = 0; i < 6; i++) {
          g.fillStyle = i % 2 ? '#c94f3d' : '#f3efe6';
          g.fillRect(bx, -hh + 4 + ((s.w - 8) * i) / 6, 6, (s.w - 8) / 6);
        }
      } else if (type === 'railyard') {
        g.strokeStyle = '#4a3f35';
        g.lineWidth = 1.6;
        for (let i = 0; i < 3; i++) {
          const y = -hh + 8 + i * ((s.w - 16) / 2);
          g.beginPath();
          g.moveTo(bx, y);
          g.lineTo(hw - 2, y);
          g.stroke();
        }
        const wag = ['#7d4f3a', '#3f5d7d', '#5e7d45'];
        for (let i = 0; i < 5; i++) {
          g.fillStyle = wag[i % 3];
          g.fillRect(bx + 4 + i * 15, -hh + 5 + (i % 3) * ((s.w - 16) / 2), 12, 6);
        }
      } else {
        // Factory: building with a coloured roof and a chimney
        const roof = GOODS[s.spec.out].color;
        g.fillStyle = '#7b7f86';
        g.fillRect(bx, -hh + 5, bw, s.w - 10);
        g.fillStyle = roof;
        g.globalAlpha *= 0.85;
        for (let i = 0; i < 3; i++) g.fillRect(bx + 2 + (i * (bw - 4)) / 3, -hh + 7, (bw - 4) / 3 - 2, s.w - 14);
        g.globalAlpha = locked ? 0.5 : 1;
        g.fillStyle = '#4b4e53';
        g.beginPath();
        g.arc(hw - 9, hh - 11, 4.5, 0, Math.PI * 2);
        g.fill();
      }
      // Parked trucks in the yard
      if (!locked) {
        const parked = [...s.bays, ...s.yard, ...s.exitQ];
        const yardW = Math.min(26, s.d * 0.4);
        parked.slice(0, 6).forEach((t, i) => {
          const m = TP.VEHICLES[t.model];
          const y = -hh + 5 + i * ((s.w - 10) / Math.max(4, parked.length));
          g.fillStyle = '#2b3440';
          g.fillRect(-hw + 2, y, 4, m.wid);
          g.fillStyle = t.cargo ? GOODS[t.route.good].color : '#9aa0a8';
          g.fillRect(-hw + 6, y, Math.min(yardW - 6, m.len - 4), m.wid);
        });
      }
      g.restore();
      // Picking: light up where the goods can go
      if (picking) {
        const ok = s !== picking.from && !locked && siteAccepts(s, picking.from.spec.out);
        const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 180);
        if (ok || s === picking.from) {
          g.strokeStyle = s === picking.from ? 'rgba(255,255,255,0.9)' : `rgba(255,201,74,${0.55 + 0.45 * pulse})`;
          g.lineWidth = 3;
          g.beginPath();
          g.arc(s.x, s.y, Math.max(s.w, s.d) * 0.62 + 4 + (ok ? pulse * 3 : 0), 0, Math.PI * 2);
          g.stroke();
        }
      }
      if ((selected && selected.kind === 'site' && selected.id === s.id) || (hover && hover.site === s)) {
        g.strokeStyle = selected && selected.id === s.id && selected.kind === 'site' ? '#ffc94a' : 'rgba(255,255,255,0.7)';
        g.lineWidth = 2.5;
        g.save();
        g.transform(c, sn, -sn, c, s.x, s.y);
        g.strokeRect(-s.d / 2 - 4, -s.w / 2 - 4, s.d + 8, s.w + 8);
        g.restore();
      }
    }

    function drawVehicles(view, k, ox, oy) {
      const p = tmpP;
      for (const v of sim.vehicles) {
        sim.posOf(v, p);
        if (p.x < view.x0 - 20 || p.x > view.x1 + 20 || p.y < view.y0 - 20 || p.y > view.y1 + 20) continue;
        const c = Math.cos(p.ang) * k;
        const s = Math.sin(p.ang) * k;
        g.setTransform(c, s, -s, c, ox + p.x * k, oy + p.y * k);
        const L = v.len;
        const W = v.wid;
        if (v.owner) {
          const t = v.owner;
          g.fillStyle = '#1f262f';
          g.fillRect(-L / 2 - 0.5, -W / 2 - 0.5, L + 1, W + 1);
          g.fillStyle = t.cargo ? v.color : '#a3a9b1';
          g.fillRect(-L / 2, -W / 2, L - 3.5, W);
          g.fillStyle = '#e8edf2';
          g.fillRect(L / 2 - 3, -W / 2, 3, W);
          if (selected && selected.kind === 'route' && selected.route === t.route) {
            g.strokeStyle = '#ffc94a';
            g.lineWidth = 1.2;
            g.strokeRect(-L / 2 - 1.5, -W / 2 - 1.5, L + 3, W + 3);
          }
        } else {
          g.fillStyle = CAR_COLORS[v.id % CAR_COLORS.length];
          g.fillRect(-L / 2, -W / 2, L, W);
          if (cam.z > 1.4) {
            g.fillStyle = 'rgba(30,40,55,0.75)';
            g.fillRect(L / 2 - 3.6, -W / 2 + 0.7, 1.6, W - 1.4);
            g.fillRect(-L / 2 + 1.2, -W / 2 + 0.7, 1.2, W - 1.4);
          }
        }
        if (v.v < 1 && v.link && cam.z > 1) {
          g.fillStyle = '#ff3b30';
          g.fillRect(-L / 2 - 0.6, -W / 2 + 0.3, 0.9, 1.2);
          g.fillRect(-L / 2 - 0.6, W / 2 - 1.5, 0.9, 1.2);
        }
      }
    }
    function drawHeadlights(view, night) {
      const p = tmpP;
      g.fillStyle = `rgba(255,236,170,${0.22 * night})`;
      for (const v of sim.vehicles) {
        sim.posOf(v, p);
        if (p.x < view.x0 - 20 || p.x > view.x1 + 20 || p.y < view.y0 - 20 || p.y > view.y1 + 20) continue;
        const c = Math.cos(p.ang);
        const s = Math.sin(p.ang);
        const fx = p.x + (c * v.len) / 2;
        const fy = p.y + (s * v.len) / 2;
        g.beginPath();
        g.moveTo(fx - s * 2.5, fy + c * 2.5);
        g.lineTo(fx + c * 18 - s * 6, fy + s * 18 + c * 6);
        g.lineTo(fx + c * 18 + s * 6, fy + s * 18 - c * 6);
        g.lineTo(fx + s * 2.5, fy - c * 2.5);
        g.fill();
      }
    }

    const LIGHT = { green: '#3ddc6e', yellow: '#ffc233', red: '#ff4b3e' };
    function drawControls(inView) {
      for (const J of sim.net.junctionList) {
        if (!inView(J.x, J.y, J.x, J.y)) continue;
        const ctl = J.control;
        if (ctl.type === 'roundabout') continue;
        for (const arm of J.arms) {
          const link = arm.inLink;
          TP.linkPos(link, link.L, 0, tmpP);
          const nx = -Math.sin(tmpP.ang);
          const ny = Math.cos(tmpP.ang);
          const off = (link.pocket ? TP.LW * 1.5 : TP.LW) + 2;
          const x = tmpP.x + nx * off - Math.cos(tmpP.ang) * 2;
          const y = tmpP.y + ny * off - Math.sin(tmpP.ang) * 2;
          if (ctl.type === 'lights') {
            const turns = ['L', 'S', 'R'].filter((t) => J.movements.some((m) => m.inArm === arm && m.turn === t));
            g.fillStyle = '#1b1f24';
            const n = cam.z > 1.1 ? turns.length : 1;
            g.fillRect(x - 2.6, y - 2.6 - (n - 1) * 2.4, 5.2, 5.2 + (n - 1) * 4.8);
            const states = turns.map((t) => {
              const mv = J.movements.find((m) => m.inArm === arm && m.turn === t);
              return TP.lightState(J, mv);
            });
            const shown = n === 1 ? [states.includes('green') ? 'green' : states.includes('yellow') ? 'yellow' : 'red'] : states;
            shown.forEach((st, i) => {
              g.fillStyle = LIGHT[st];
              g.beginPath();
              g.arc(x, y - (n - 1) * 2.4 + i * 4.8, 1.8, 0, Math.PI * 2);
              g.fill();
            });
          } else {
            const sign = ctl.signs[arm.key];
            if (sign === 'major') continue;
            if (sign === 'yield') {
              g.fillStyle = '#ffffff';
              g.strokeStyle = '#d23b2f';
              g.lineWidth = 1.1;
              g.beginPath();
              g.moveTo(x - 3.4, y - 2.4);
              g.lineTo(x + 3.4, y - 2.4);
              g.lineTo(x, y + 3.4);
              g.closePath();
              g.fill();
              g.stroke();
            } else {
              g.fillStyle = '#d23b2f';
              g.beginPath();
              for (let i = 0; i < 8; i++) {
                const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
                g.lineTo(x + Math.cos(a) * 3.4, y + Math.sin(a) * 3.4);
              }
              g.fill();
              g.fillStyle = '#fff';
              g.fillRect(x - 2, y - 0.5, 4, 1);
            }
          }
        }
      }
    }

    function drawJunctionSelection(J) {
      g.strokeStyle = '#ffc94a';
      g.lineWidth = 2;
      g.setLineDash([4, 3]);
      g.beginPath();
      g.arc(J.x, J.y, (J.control.type === 'roundabout' ? TP.RB_RING + 12 : J.R + 7), 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
      if (J.control.type === 'lights') {
        const ph = J.control.phases[hoverPhase >= 0 ? hoverPhase : J.ph];
        if (!ph) return;
        for (const mv of J.movements) {
          if (!ph.moves.includes(`${mv.inArm.key}:${mv.turn}`)) continue;
          g.strokeStyle = mv.turn === 'L' ? 'rgba(255,214,90,0.9)' : 'rgba(80,230,120,0.9)';
          g.lineWidth = 2;
          g.stroke(mv.path);
          const end = mv.pl.pts[mv.pl.pts.length - 1];
          const prev = mv.pl.pts[mv.pl.pts.length - 2];
          const a = Math.atan2(end.y - prev.y, end.x - prev.x);
          g.fillStyle = g.strokeStyle;
          g.beginPath();
          g.moveTo(end.x + Math.cos(a) * 3, end.y + Math.sin(a) * 3);
          g.lineTo(end.x + Math.cos(a + 2.5) * 3.5, end.y + Math.sin(a + 2.5) * 3.5);
          g.lineTo(end.x + Math.cos(a - 2.5) * 3.5, end.y + Math.sin(a - 2.5) * 3.5);
          g.fill();
        }
      }
    }

    function drawFlow() {
      for (const r of routes) {
        const st = routeStats(r);
        const w = 2 + Math.min(10, st.units * 0.9);
        const mx = (r.from.x + r.to.x) / 2;
        const my = (r.from.y + r.to.y) / 2;
        const dx = r.to.x - r.from.x;
        const dy = r.to.y - r.from.y;
        const len = Math.hypot(dx, dy) || 1;
        const cx = mx - (dy / len) * len * 0.15;
        const cy = my + (dx / len) * len * 0.15;
        g.strokeStyle = 'rgba(20,20,20,0.5)';
        g.lineWidth = w + 3;
        g.beginPath();
        g.moveTo(r.from.x, r.from.y);
        g.quadraticCurveTo(cx, cy, r.to.x, r.to.y);
        g.stroke();
        g.strokeStyle = GOODS[r.good].color;
        g.lineWidth = w;
        g.stroke();
        // arrow at the middle of the curve
        const ax = 0.25 * r.from.x + 0.5 * cx + 0.25 * r.to.x;
        const ay = 0.25 * r.from.y + 0.5 * cy + 0.25 * r.to.y;
        const a = Math.atan2(r.to.y - r.from.y, r.to.x - r.from.x);
        g.fillStyle = GOODS[r.good].color;
        g.beginPath();
        g.moveTo(ax + Math.cos(a) * (w + 8), ay + Math.sin(a) * (w + 8));
        g.lineTo(ax + Math.cos(a + 2.4) * (w + 6), ay + Math.sin(a + 2.4) * (w + 6));
        g.lineTo(ax + Math.cos(a - 2.4) * (w + 6), ay + Math.sin(a - 2.4) * (w + 6));
        g.fill();
      }
    }

    function drawLabels(inView) {
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      // District names when zoomed out
      if (cam.z < 0.6) {
        g.font = '700 15px system-ui, sans-serif';
        for (const d of world.districts) {
          const p = toScreen(d.x, d.y);
          const locked = d.id >= S.unlocked;
          g.fillStyle = locked ? 'rgba(30,35,45,0.55)' : 'rgba(255,255,255,0.85)';
          g.strokeStyle = locked ? 'rgba(255,255,255,0.35)' : 'rgba(20,25,35,0.7)';
          g.lineWidth = 3;
          const label = locked ? `🔒 ${d.name}` : d.name;
          g.strokeText(label, p.x, p.y - 30);
          g.fillText(label, p.x, p.y - 30);
        }
      }
      // Site badges
      for (const s of sites) {
        if (!inView(s.x - 60, s.y - 60, s.x + 60, s.y + 60, 0)) continue;
        const locked = s.district >= S.unlocked;
        const p = toScreen(s.x, s.y);
        const y = p.y - Math.max(s.w, s.d) * 0.5 * cam.z - 12;
        const good = s.spec.out;
        if (cam.z < 0.42) {
          g.fillStyle = locked ? 'rgba(60,60,60,0.7)' : good ? GOODS[good].color : '#e9e2d0';
          g.beginPath();
          g.arc(p.x, p.y, 6, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = 'rgba(0,0,0,0.6)';
          g.lineWidth = 1.5;
          g.stroke();
          continue;
        }
        g.font = '600 11px system-ui, sans-serif';
        const name = locked ? `🔒 ${s.name}` : s.name;
        const tw = g.measureText(name).width + 12;
        g.fillStyle = locked ? 'rgba(30,34,40,0.6)' : 'rgba(17,23,33,0.85)';
        roundRect(p.x - tw / 2, y - 9, tw, 18, 5);
        g.fill();
        g.fillStyle = locked ? '#b8bec7' : '#fff';
        g.fillText(name, p.x, y + 0.5);
        if (!locked && good) {
          const cap = capOf(s);
          const f = clamp(s.out / cap, 0, 1);
          g.fillStyle = 'rgba(17,23,33,0.85)';
          g.fillRect(p.x - tw / 2 + 3, y + 10, tw - 6, 5);
          g.fillStyle = f > 0.95 ? '#ff6b6b' : GOODS[good].color;
          g.fillRect(p.x - tw / 2 + 4, y + 11, (tw - 8) * f, 3);
        }
      }
      // Project price tags
      if (cam.z > 0.4) {
        g.font = '700 11px system-ui, sans-serif';
        for (const pj of world.projects) {
          if (S.projects.includes(pj.id) || !inView(pj.x, pj.y, pj.x, pj.y, 0)) continue;
          const p = toScreen(pj.x, pj.y);
          const label = `${pj.kind === 'bridge' ? 'Bridge' : 'Bypass'} ${fmt(pj.cost)}`;
          const tw = g.measureText(label).width + 12;
          g.fillStyle = pj.kind === 'bridge' ? 'rgba(40,70,140,0.9)' : 'rgba(120,80,30,0.9)';
          roundRect(p.x - tw / 2, p.y - 9, tw, 18, 9);
          g.fill();
          g.fillStyle = '#fff';
          g.fillText(label, p.x, p.y + 0.5);
        }
      }
    }
    function roundRect(x, y, w, hh, r) {
      g.beginPath();
      g.moveTo(x + r, y);
      g.arcTo(x + w, y, x + w, y + hh, r);
      g.arcTo(x + w, y + hh, x, y + hh, r);
      g.arcTo(x, y + hh, x, y, r);
      g.arcTo(x, y, x + w, y, r);
      g.closePath();
    }

    // ================================================================ menus
    function helpList() {
      return h(
        'ol',
        { class: 'tp-help' },
        h('li', {}, 'Forests, farms, mines and pits make raw goods. Factories turn them into dearer ones. Markets and the rail yard buy.'),
        h('li', {}, 'Click a site, press “New route”, then click where the goods go. Buy more trucks as goods pile up.'),
        h('li', {}, 'Townsfolk share your roads and pack them at the morning and evening rush.'),
        h('li', {}, 'Click a junction to set who gives way, fit lights and edit their phases, or build a roundabout. Add turn lanes, widen roads, buy bypasses and bridges.'),
        h('li', {}, 'Hold every rate in the regional goal for 30 s to open the next district.'),
        h('li', {}, 'Drag or WASD to pan, wheel to zoom, 1–7 for tools, Space to pause, Esc to cancel.'),
      );
    }
    function openMenu() {
      const wasPaused = paused;
      paused = true;
      overlay.show({
        kicker: world ? world.townName : 'Throughput',
        title: 'Paused',
        content: helpList(),
        stats: world
          ? [
              ['Cash', fmt(S.cash)],
              ['Earned', fmt(S.stats.earned)],
              ['Units delivered', S.stats.delivered.toLocaleString('en-US')],
              ['Districts open', `${S.unlocked} / ${world.districts.length}`],
            ]
          : [],
        buttons: [
          {
            label: 'Resume',
            primary: true,
            onClick: () => {
              overlay.hide();
              paused = wasPaused;
              renderTop();
            },
          },
          { label: 'New town', onClick: () => newGameDialog(true) },
          { label: 'Quit to menu', onClick: () => exit() },
        ],
      });
    }

    function newGameDialog(canCancel) {
      paused = true;
      const state = { seed: Math.floor(Math.random() * 99999) + 1, size: 'medium', river: true };
      const seedIn = h('input', { class: 'tp-input', type: 'number', min: '1', max: '999999999', value: String(state.seed), 'aria-label': 'Seed' });
      const codeIn = h('input', { class: 'tp-input', type: 'text', placeholder: 'e.g. MR-48213', 'aria-label': 'Town code' });
      const preview = h('canvas', { class: 'tp-new__preview', width: '600', height: '400' });
      const codeOut = h('p', { class: 'tp-new__code' });
      const segs = [];
      const seg = (key, choices) => {
        const el = h('div', { class: 'tp-seg' });
        const paint = () => [...el.children].forEach((b, i) => b.setAttribute('aria-pressed', String(choices[i][0] === state[key])));
        segs.push(paint);
        for (const [v, label] of choices) {
          el.append(
            h('button', {
              type: 'button',
              onclick: () => {
                state[key] = v;
                paint();
                redraw();
              },
            }, label),
          );
        }
        paint();
        return el;
      };
      const sizeSeg = seg('size', [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']]);
      const riverSeg = seg('river', [[false, 'No river'], [true, 'River']]);
      let timer = 0;
      function redraw() {
        clearTimeout(timer);
        timer = setTimeout(() => {
          const w = TP.generate(state);
          drawPreview(preview, w);
          codeOut.textContent = `${w.townName} · town code ${TP.townCode(state)}`;
        }, 60);
      }
      seedIn.addEventListener('input', () => {
        state.seed = Math.max(1, Math.min(999999999, Math.floor(Number(seedIn.value) || 1)));
        redraw();
      });
      codeIn.addEventListener('input', () => {
        const o = TP.parseTownCode(codeIn.value);
        if (!o) return;
        Object.assign(state, o);
        seedIn.value = String(o.seed);
        for (const paint of segs) paint();
        redraw();
      });
      const content = h(
        'div',
        { class: 'tp-new' },
        h('div', { class: 'tp-new__map' }, preview, codeOut),
        h(
          'div',
          { class: 'tp-new__fields' },
          h('label', { class: 'tp-field' }, h('span', {}, 'Seed'), h('div', { class: 'tp-input-row' }, seedIn, h('button', { class: 'tp-btn', type: 'button', onclick: () => {
            state.seed = Math.floor(Math.random() * 99999) + 1;
            seedIn.value = String(state.seed);
            redraw();
          } }, 'Random'))),
          h('div', { class: 'tp-field' }, h('span', {}, 'Size'), sizeSeg),
          h('div', { class: 'tp-field' }, h('span', {}, 'Landscape'), riverSeg),
          h('label', { class: 'tp-field' }, h('span', {}, 'Or a town code'), codeIn),
        ),
      );
      redraw();
      overlay.show({
        kicker: 'Throughput',
        title: 'Found a new town',
        text: canCancel ? 'Starting again replaces your current town.' : 'Get goods moving through a busy town. Every town is generated from its seed.',
        content,
        buttons: [
          {
            label: 'Start',
            primary: true,
            onClick: () => {
              overlay.hide();
              startWorld(newSave({ seed: state.seed, size: state.size, river: state.river }));
              paused = false;
              speed = 1;
              save();
              if (!storage.get('seenHelp', false)) {
                storage.set('seenHelp', true);
                showHelp();
              }
            },
          },
          canCancel && { label: 'Cancel', onClick: () => openMenu() },
        ].filter(Boolean),
      });
    }
    function showHelp() {
      paused = true;
      overlay.show({
        kicker: world.townName,
        title: 'How to play',
        content: helpList(),
        buttons: [
          {
            label: 'Start driving',
            primary: true,
            onClick: () => {
              overlay.hide();
              paused = false;
            },
          },
        ],
      });
    }
    function drawPreview(cv, w) {
      const c = cv.getContext('2d');
      const k = Math.min(cv.width / w.W, cv.height / w.H);
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = '#9fb487';
      c.fillRect(0, 0, cv.width, cv.height);
      c.setTransform(k, 0, 0, k, (cv.width - w.W * k) / 2, (cv.height - w.H * k) / 2);
      c.fillStyle = '#a9bd8d';
      c.fillRect(0, 0, w.W, w.H);
      for (const core of w.cores) {
        c.fillStyle = 'rgba(196,190,170,0.6)';
        c.beginPath();
        c.arc(core.x, core.y, core.r, 0, Math.PI * 2);
        c.fill();
      }
      if (w.river) {
        c.strokeStyle = '#5b9bcb';
        c.lineWidth = w.river.width;
        c.lineCap = 'round';
        c.beginPath();
        w.river.pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
        c.stroke();
      }
      c.strokeStyle = '#555a60';
      c.lineWidth = 16;
      c.lineJoin = 'round';
      c.beginPath();
      for (const e of w.edges) {
        c.moveTo(w.nodes[e.a].x, w.nodes[e.a].y);
        c.lineTo(w.nodes[e.b].x, w.nodes[e.b].y);
      }
      c.stroke();
      for (const s of w.sites) {
        const good = TYPES[s.type].out;
        c.fillStyle = s.district === 0 ? (good ? GOODS[good].color : '#f3efe6') : 'rgba(60,60,60,0.55)';
        c.beginPath();
        c.arc(s.x, s.y, 34, 0, Math.PI * 2);
        c.fill();
      }
    }

    // ================================================================ main loop
    let acc = 0;
    let uiT = 0;
    let alertT = 0;
    let saveT = 0;
    const loop = kit.loop(signal, (dt) => {
      if (!world) return;
      // Camera: keys and fly-to
      const pan = (620 / cam.z) * dt;
      if (!overlay.visible) {
        if (keys.isDown('KeyA', 'ArrowLeft')) cam.x -= pan;
        if (keys.isDown('KeyD', 'ArrowRight')) cam.x += pan;
        if (keys.isDown('KeyW', 'ArrowUp')) cam.y -= pan;
        if (keys.isDown('KeyS', 'ArrowDown')) cam.y += pan;
        if (keys.held.size) {
          clampCam();
          if (['KeyA', 'KeyD', 'KeyW', 'KeyS', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].some((c) => keys.held.has(c))) flight = null;
        }
      }
      if (flight) {
        flight.t = Math.min(1, flight.t + dt * 2.2);
        const e = flight.t * flight.t * (3 - 2 * flight.t);
        cam.x = flight.from.x + (flight.x - flight.from.x) * e;
        cam.y = flight.from.y + (flight.y - flight.from.y) * e;
        cam.z = flight.from.z + (flight.z - flight.from.z) * e;
        clampCam();
        if (flight.t >= 1) flight = null;
      }
      if (!paused && !overlay.visible) {
        acc += dt * speed;
        let n = 0;
        while (acc >= DT && n < 12) {
          gameStep(DT);
          acc -= DT;
          n++;
        }
        if (n >= 12) acc = 0;
      }
      draw();
      uiT += dt;
      if (uiT > 0.25) {
        uiT = 0;
        renderTop();
        renderContract();
        for (const f of live) f();
        if (selected && selected.kind === 'junction') {
          const J = sim.net.junctions.get(selected.node);
          const cards = panel.querySelectorAll('.tp-phase');
          if (J && J.control.type === 'lights') cards.forEach((c, i) => c.classList.toggle('is-live', i === J.ph));
        }
      }
      alertT += dt;
      if (alertT > 1) {
        alertT = 0;
        computeAlerts();
        renderDrawer();
      }
      saveT += dt;
      if (saveT > 20) {
        saveT = 0;
        save();
      }
    });

    // ================================================================ start
    const existing = loadSave();
    if (existing) {
      try {
        startWorld(existing);
        loop.start();
        toast(`Welcome back to ${world.townName}.`);
      } catch (err) {
        console.warn('[throughput] could not load the saved town, starting fresh', err);
        world = null;
        loop.start();
        newGameDialog(false);
      }
    } else {
      loop.start();
      newGameDialog(false);
    }
    window.addEventListener('pagehide', save, { signal });
    kit.onHide(signal, save);

    if (DEBUG) {
      window.__throughput = {
        get world() {
          return world;
        },
        get sim() {
          return sim;
        },
        get mods() {
          return mods;
        },
        get S() {
          return S;
        },
        get sites() {
          return sites;
        },
        get routes() {
          return routes;
        },
        get cam() {
          return cam;
        },
        get selected() {
          return selected;
        },
        get paused() {
          return paused;
        },
        get alerts() {
          return alerts;
        },
        start(opts) {
          overlay.hide();
          startWorld(newSave(opts));
          paused = false;
          return world.townName;
        },
        fast(seconds) {
          const n = Math.round(seconds / DT);
          for (let i = 0; i < n; i++) gameStep(DT);
          renderContract();
          computeAlerts();
          renderDrawer(true);
        },
        rate,
        route(fromId, toId, trucks = 1, model = 'van') {
          const r = makeRoute(sites[fromId], sites[toId], sites[fromId].spec.out);
          r.born = sim.time;
          for (let i = 0; i < trucks; i++) addTruck(r, model, i * 2);
          renderDrawer(true);
          return r.id;
        },
        screenOf(x, y) {
          const rect = canvas.getBoundingClientRect();
          const p = toScreen(x, y);
          return { x: rect.left + p.x, y: rect.top + p.y };
        },
        flyTo(x, y, z) {
          flight = null;
          cam.x = x;
          cam.y = y;
          if (z) cam.z = z;
          clampCam();
        },
        save,
        setPaused(v) {
          paused = v;
        },
      };
    }

    return () => {
      save();
      if (DEBUG) delete window.__throughput;
    };
  },
});
