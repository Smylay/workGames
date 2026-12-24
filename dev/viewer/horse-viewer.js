// The page behind horse.html: buttons, camera, and what the horses do. Development only.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const C = window.HorseCoats;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const AGES = [[0, 'Newborn'], [0.5, '6 months'], [1, 'Yearling'], [2, '2 years'], [4, 'Grown']];
  const SPEEDS = { walk: 1.6, trot: 3.5, canter: 5.8, gallop: 13 };
  const VIEWS = {
    // round the horse in degrees (0 is its right side, 90 its front), up in degrees, metres away
    side: ['Side', 8, 4, 7.4], front: ['Front', 66, 6, 6.6], behind: ['Behind', -72, 12, 7], above: ['Above', 0, 62, 9], her: ['Her', 48, 2, 2.1], head: ["Horse's head", 40, 3, 2.9],
  };
  const LABEL = { bay: 'Bay', chestnut: 'Chestnut', black: 'Black', palomino: 'Palomino', buckskin: 'Buckskin', cremello: 'Cremello', dun: 'Dun', mouseDun: 'Mouse dun', grey: 'Grey', roan: 'Strawberry roan', blueRoan: 'Blue roan', piebald: 'Piebald', skewbald: 'Skewbald' };

  const S = {
    mode: 'ride', does: 'canter', speed: 5.8, turn: 0, high: 1, age: 4, wear: 'rider', coat: 'bay',
    mother: 'chestnut', father: 'grey', years: 0, view: 'side', rate: 1, held: matchMedia('(prefers-reduced-motion: reduce)').matches,
    yaw: 0, tilt: 0, zoom: 1, time: 0, scale: 1, dirty: true, seed: 5,
  };
  window.horseViewer = S;

  function start() {
    const live = $('live');
    const renderer = new THREE.WebGLRenderer({ canvas: live, antialias: false, preserveDrawingBuffer: true });
    if (!renderer.capabilities.isWebGL2) throw new Error('WebGL 2 is missing');
    const paint = window.HorsePaint(THREE, renderer);
    const scene = new THREE.Scene();
    const field = window.HorseScene(THREE);
    paint.scenery(field.meshes);
    scene.add(field.group);
    field.fence.visible = false;
    const camera = new THREE.PerspectiveCamera(28, 16 / 9, 0.1, 400);

    // ---------------------------------------------------------------- horses
    /** One horse on the page: its joints and meshes, its movement, and what it is up to. */
    function horse({ age, rider = false, tack = 'none', coat, x = 0, z = 0, heading = 0, seed = 1 }) {
      const rig = window.HorseRig(THREE, { age, rider, tack });
      const moves = window.HorseMoves.create({ bones: rig.frame.bones, x, z, heading, seed });
      scene.add(rig.group);
      const me = { rig, moves, age, fresh: true };
      me.paint = (genes, years) => paint.dress(rig, C.look(genes, years));
      me.paint(coat, age);
      const wind = [0, 0, 0];
      me.step = (dt) => {
        moves.step(dt);
        const p = moves.pose();
        rig.pose(p);
        // the air going past, in the horse's own directions, with a little breeze
        const c = Math.cos(moves.at.heading);
        const s = Math.sin(moves.at.heading);
        wind[0] = -moves.speed * 0.95 - 1.2 * c;
        wind[2] = -1.2 * s + 0.2;
        if (me.fresh) rig.settle(wind, 1);
        else for (let left = Math.min(dt, 0.06); left > 1e-4; left -= 1 / 60) rig.flow(Math.min(left, 1 / 60), wind);
        rig.finish();
        me.fresh = false;
        rig.group.position.set(moves.at.x, moves.at.y, moves.at.z);
        rig.group.rotation.y = moves.at.heading;
      };
      me.gone = () => rig.dispose();
      return me;
    }
    let cast = [];
    const clear = () => {
      cast.forEach((h) => h.gone());
      cast = [];
      field.fence.visible = false;
    };
    const genesOf = (k) => (typeof k === 'string' ? C.STOCK[k] : k);
    function ride() {
      clear();
      const h = horse({ age: S.age, rider: S.age >= 4, tack: S.age >= 4 ? 'all' : 'collar', coat: genesOf(S.coat) });
      if (S.age < 4) h.paint(genesOf(S.coat), S.age);
      cast = [h];
      wear();
      act.next = 0;
      act.fence = null;
    }
    const wear = () => {
      const w = S.age < 4 && (S.wear === 'rider' || S.wear === 'saddle') ? 'none' : S.wear;
      cast[0].rig.show({ rider: w === 'rider', tack: w === 'rider' || w === 'saddle' ? 'saddle' : w });
      cast[0].fresh = true;
    };
    let baby = null;
    const RING = 2.4; // metres from the mother that the foal runs round her
    function family(born) {
      if (born || !baby) {
        let s = (S.seed = (S.seed * 48271) % 2147483647);
        const rng = () => (s = (s * 16807) % 2147483647) / 2147483647;
        baby = C.breed(genesOf(S.mother), genesOf(S.father), rng);
      }
      clear();
      cast = [
        horse({ age: S.years, coat: baby, x: -0.1, z: RING - 1.5, heading: 0, seed: 3 }),
        horse({ age: 4, coat: genesOf(S.mother), x: -0.5, z: -1.5, heading: 0.12, seed: 5 }),
        horse({ age: 4, coat: genesOf(S.father), x: 3.5, z: -3.8, heading: 2.75, seed: 9 }),
      ];
      cast[0].next = 3;
      cast[1].next = 6;
      cast[2].next = 2;
    }

    // ---------------------------------------------------------------- what they do
    const act = { next: 0, fence: null };
    function direct(dt) {
      if (S.mode === 'family') {
        const [foal, mare, sire] = cast;
        for (const h of [mare, sire]) if ((h.next -= dt) < 0) (h.next = 7 + Math.random() * 8), (h.moves.ask.graze = !h.moves.ask.graze);
        foal.next -= dt;
        const m = foal.moves;
        if (foal.next < 0) {
          // stand, graze, then a ring round its mother
          foal.turnNo = ((foal.turnNo || 0) + 1) % 3;
          foal.next = [5, 7, 99][foal.turnNo];
          m.ask.graze = foal.turnNo === 1;
          foal.lap = foal.turnNo === 2 ? { from: m.at.heading } : null;
        }
        if (foal.lap) {
          const done = m.at.heading - foal.lap.from;
          const fast = S.years < 1 ? 3 : 3.4;
          m.ask.speed = done < 5.4 ? fast : 1;
          // round the ring, steering back to it when it drifts off
          const [dx, dz] = [m.at.x - mare.moves.at.x, m.at.z - mare.moves.at.z];
          const off = Math.hypot(dx, dz) - RING;
          const swing = Math.atan2(dx, dz) + Math.max(-0.5, Math.min(0.5, off * 0.7)) - m.at.heading;
          m.ask.turn = m.speed / RING + 2.2 * Math.atan2(Math.sin(swing), Math.cos(swing)) * Math.min(1, m.speed);
          if (done > Math.PI * 2 - 0.12) {
            foal.lap = null;
            foal.next = 5;
            foal.turnNo = 0;
            m.ask.speed = m.ask.turn = 0;
          }
        }
        return;
      }
      const m = cast[0].moves;
      const a = m.ask;
      a.graze = S.does === 'graze';
      a.gait = null;
      const pace = m.frame.k ** 0.5;
      if (S.does === 'jump' || S.does === 'refuse') {
        a.turn = 0;
        a.speed = 5.8 * pace;
        const dir = [Math.cos(m.at.heading), -Math.sin(m.at.heading)];
        const f = act.fence;
        const togo = f ? (f.x - m.at.x) * dir[0] + (f.z - m.at.z) * dir[1] : -99;
        if (f && f.turning !== undefined) {
          // after a refusal: stand a moment, turn round, and go again
          a.speed = 0;
          f.turning -= dt;
          if (f.turning < 0) {
            a.turn = 1.3;
            if (m.at.heading > f.heading + Math.PI) act.fence = null;
          }
        } else if (togo < -7 && m.doing === 'go' && m.speed > a.speed * 0.9 && Math.abs(m.turn) < 0.03) {
          const D = 24 * pace;
          const high = S.high * (m.frame.k < 0.99 ? 0.6 : 1);
          act.fence = { x: m.at.x + dir[0] * D, z: m.at.z + dir[1] * D, heading: m.at.heading };
          field.setFence(act.fence.x, act.fence.z, m.at.heading, high);
          field.fence.visible = true;
          if (S.does === 'jump') m.jump({ height: high, distance: D });
          else m.refuse({ distance: D });
        }
        if (m.events.some((e) => e.type === 'stop')) act.fence.turning = 1.6;
      } else {
        a.speed = S.does === 'graze' || S.does === 'halt' ? 0 : S.speed * pace;
        a.turn = (S.turn + (keys.left - keys.right)) * (S.speed < 0.3 ? 0.9 : Math.min(1.2, 0.35 + S.speed * 0.12));
        if (keys.up || keys.down) setSpeed(S.speed + (keys.up - keys.down) * dt * 3);
        if (keys.jump) (keys.jump = 0), m.jump({ height: 0.8 });
      }
    }
    const keys = { up: 0, down: 0, left: 0, right: 0, jump: 0 };

    // ---------------------------------------------------------------- camera and one frame
    const look = new THREE.Vector3(0.1, 1.2, 0);
    const want = new THREE.Vector3();
    let facing = 0;
    const cam = { yaw: 8, tilt: 4, far: 7.4 };
    function frame(dt) {
      S.time += dt;
      direct(dt);
      for (const h of cast) h.step(dt);
      const lead = cast[0];
      const { at } = lead.moves;
      const family = S.mode === 'family';
      const size = lead.rig.frame.height / 1.6;
      const [, yaw, tilt, far] = VIEWS[S.view];
      const close = !family && (S.view === 'her' || S.view === 'head');
      const bone = S.view === 'her' && lead.rig.seat.rider ? 'rhead' : 'head';
      if (close) want.copy(lead.rig.at[bone]).add({ x: bone === 'head' ? 0.12 * size : 0.02, y: bone === 'head' ? -0.12 * size : -0.03, z: 0 });
      else want.set(family ? 0.6 : 0.12, family ? 0.95 : (1.2 + (lead.moves.doing === 'jump' ? 0.25 : 0)) * size, family ? -0.8 : 0);
      if (family) look.copy(want);
      else {
        want.applyAxisAngle(THREE.Object3D.DefaultUp || new THREE.Vector3(0, 1, 0), at.heading);
        want.x += at.x;
        want.z += at.z;
        const from = lead.moves.speed * dt;
        look.x += Math.cos(at.heading) * from;
        look.z -= Math.sin(at.heading) * from;
        look.lerp(want, S.jumpCut ? 1 : 1 - Math.exp(-dt * (close ? 14 : 7)));
      }
      let off = (family ? 0 : at.heading) - facing;
      off -= Math.round(off / (Math.PI * 2)) * Math.PI * 2;
      facing += off * (S.jumpCut ? 1 : 1 - Math.exp(-dt * 2.2));
      const q = S.jumpCut ? 1 : 1 - Math.exp(-dt * 6);
      cam.yaw += (yaw - cam.yaw) * q;
      cam.tilt += (tilt - cam.tilt) * q;
      cam.far += (far * (close ? (bone === 'head' ? size : 1) : family ? 1.12 : 0.35 + 0.65 * size) - cam.far) * q;
      S.jumpCut = false;
      const box = live.parentElement.getBoundingClientRect();
      const r = cam.far * S.zoom * Math.max(1, 1.45 / (box.width / box.height));
      const a = (cam.yaw * Math.PI) / 180 + S.yaw + facing;
      const e = clamp((cam.tilt * Math.PI) / 180 + S.tilt, -0.05, 1.45);
      camera.position.set(look.x + Math.sin(a) * Math.cos(e) * r, Math.max(0.2, look.y + Math.sin(e) * r), look.z + Math.cos(a) * Math.cos(e) * r);
      camera.lookAt(look);
      field.around(at.x, at.z);
      const k = Math.min((devicePixelRatio || 1) * 1.25, 1.75) * S.scale; // a little finer than the screen, to smooth the edges
      const w = Math.max(320, Math.round(box.width * k));
      const h = Math.max(180, Math.round(box.height * k));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (live.width !== w || live.height !== h) renderer.setSize(w, h, false);
      paint.size(w, h);
      paint.render(scene, camera, { time: S.time, focus: family ? [0.8, 1, -1] : [at.x, 1.2, at.z], reach: family ? 5.5 : 3.8, hide: field.far });
      tell(lead);
    }
    window.horseFrame = frame;
    window.horseFrameQuick = (dt) => (direct(dt), cast.forEach((h) => h.step(dt))); // without painting, for tests
    window.horseCast = () => cast;

    // ---------------------------------------------------------------- the line under the picture
    const DOING = { halt: 'Standing', jump: 'Jumping', refuse: 'Refusing' };
    function tell({ moves, age }) {
      const st = moves.stride();
      const feet = moves.hooves();
      for (const id in feet) $('h' + id).classList.toggle('down', feet[id].down);
      let name = DOING[moves.doing] || moves.gait[0].toUpperCase() + moves.gait.slice(1);
      if (moves.ask.graze && moves.doing === 'halt') name = 'Grazing';
      const fast = moves.gait === 'canter' || moves.gait === 'gallop';
      if (moves.doing === 'go' && fast) name += moves.lead === 'R' ? ', right lead' : ', left lead';
      if ($('doing').textContent !== name) $('doing').textContent = name;
      const left = moves.strides();
      const facts = moves.doing === 'go' ? `${moves.speed.toFixed(1)} m/s. Stride ${st.metres.toFixed(1)} m in ${st.seconds.toFixed(2)} s${left ? `. ${Math.ceil(left)} to the fence` : ''}` : S.mode === 'family' || age < 4 ? `${cast[0].rig.frame.height.toFixed(2)} m at the withers` : '';
      if ($('facts').textContent !== facts) $('facts').textContent = facts;
    }

    // ---------------------------------------------------------------- buttons
    function choose(id, list, get, set) {
      for (const [v, label, dots] of list) {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.v = v;
        if (dots) {
          b.className = 'swatch';
          b.innerHTML = `<i style="background:linear-gradient(115deg, ${dots[0]} 62%, ${dots[1]} 62%)"></i>`;
        }
        b.append(label);
        b.onclick = () => {
          set(v);
          mark();
        };
        $(id).append(b);
      }
      marks.push(() => {
        for (const b of $(id).querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset.v === String(get()));
      });
    }
    const marks = [];
    const mark = () => {
      for (const m of marks) m();
      for (const el of document.querySelectorAll('[data-for]')) el.hidden = el.dataset.for !== S.mode;
      const fence = S.does === 'jump' || S.does === 'refuse';
      const still = S.does === 'halt' || S.does === 'graze';
      $('highBox').hidden = !fence;
      $('speedBox').hidden = fence || still;
      $('turnBox').hidden = fence || S.does === 'graze';
      for (const b of $('wear').querySelectorAll('button')) b.disabled = S.age < 4 && (b.dataset.v === 'rider' || b.dataset.v === 'saddle');
      $('view').querySelector('[data-v=her]').hidden = S.mode === 'family';
      $('view').querySelector('[data-v=head]').hidden = S.mode === 'family';
      $('speed').value = S.speed;
      $('speedOut').textContent = `${S.speed.toFixed(1)} m/s`;
      $('turnOut').textContent = Math.abs(S.turn) < 0.03 ? 'Straight' : S.turn > 0 ? 'Left' : 'Right';
      $('highOut').textContent = `${S.high.toFixed(2)} m`;
      S.dirty = true;
    };
    const setSpeed = (v) => {
      S.speed = clamp(v, 0, 16);
      S.does = S.speed < 0.2 ? 'halt' : 'free';
      mark();
    };
    choose('mode', [['ride', 'One horse'], ['family', 'A family']], () => S.mode, (v) => {
      S.mode = v;
      if (v === 'family' && (S.view === 'her' || S.view === 'head')) S.view = 'side';
      S.jumpCut = true;
      if (v === 'ride') ride();
      else family(), told();
    });
    choose('gait', [['halt', 'Stand'], ['walk', 'Walk'], ['trot', 'Trot'], ['canter', 'Canter'], ['gallop', 'Gallop'], ['jump', 'Jump'], ['refuse', 'Refuse'], ['graze', 'Graze']], () => S.does, (v) => {
      S.does = v;
      if (SPEEDS[v]) S.speed = SPEEDS[v];
      if (v === 'halt') S.turn = $('turn').value = 0;
      act.fence = null;
      field.fence.visible = false;
    });
    choose('age', AGES, () => S.age, (v) => {
      S.age = v;
      ride();
    });
    choose('wear', [['rider', 'Rider'], ['saddle', 'Saddle'], ['collar', 'Headcollar'], ['none', 'Nothing']], () => S.wear, (v) => {
      S.wear = v;
      wear();
    });
    /** The coat as seen from a distance: a roan is its own colour half mixed with white. */
    const body = (l) => (l.roan ? '#' + [1, 3, 5].map((i) => Math.round((parseInt(l.base.slice(i, i + 2), 16) + 236) / 2).toString(16).padStart(2, '0')).join('') : l.base);
    const dots = (k) => {
      const l = C.look(C.STOCK[k], 5);
      return [body(l), l.patch ? '#f3eee4' : l.mane];
    };
    choose('coat', Object.keys(C.STOCK).map((k) => [k, LABEL[k], dots(k)]), () => S.coat, (v) => {
      S.coat = v;
      cast[0].paint(genesOf(v), Math.max(S.age, S.age < 4 ? 0 : 5));
    });
    {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = 'any';
      b.textContent = 'Surprise me';
      b.onclick = () => {
        S.coat = C.random();
        cast[0].paint(S.coat, S.age < 4 ? S.age : 5);
        mark();
      };
      $('coat').append(b);
    }
    choose('years', AGES, () => S.years, (v) => {
      S.years = v;
      family();
      told();
    });
    choose('view', Object.entries(VIEWS).map(([k, v]) => [k, v[0]]), () => S.view, (v) => Object.assign(S, { view: v, yaw: 0, tilt: 0, zoom: 1 }));
    choose('time', [['1', 'Normal'], ['0.5', 'Half'], ['0.2', 'Slow'], ['0', 'Pause']], () => (S.held ? 0 : S.rate), (v) => {
      S.held = v === '0';
      if (!S.held) S.rate = +v;
    });
    $('speed').oninput = (e) => setSpeed(+e.target.value);
    $('turn').oninput = (e) => ((S.turn = Math.abs(e.target.value) < 0.06 ? 0 : -e.target.value), mark());
    $('high').oninput = (e) => ((S.high = +e.target.value), mark());
    for (const id of ['mother', 'father']) {
      for (const k in C.STOCK) $(id).append(new Option(LABEL[k], k));
      $(id).value = S[id];
      $(id).onchange = (e) => {
        S[id] = e.target.value;
        family(true);
        told();
        S.dirty = true;
      };
    }
    $('foal').onclick = () => {
      family(true);
      told();
      S.dirty = true;
    };
    function told() {
      $('foalName').textContent = C.name(baby, S.years >= 4 ? 7 : S.years);
      const m = C.markings(baby);
      const grey = baby.g[0] + baby.g[1] && S.years < 4;
      $('foalText').textContent = `${m ? `With ${m}.` : 'No white markings.'}${grey ? ' Born coloured, and will be grey by the time it is grown.' : ''}`;
      const list = C.odds(genesOf(S.mother), genesOf(S.father));
      $('odds').innerHTML = '';
      for (const o of list.slice(0, 9)) {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td></td><td class="fill"><i style="width:${(o.chance / list[0].chance) * 100}%;background:${tint(o.name)}"></i></td><td>${Math.round(o.chance * 1000) / 10}%</td>`;
        tr.firstChild.textContent = o.name;
        $('odds').append(tr);
      }
      if (list.length > 9) {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${list.length - 9} rarer colours</td><td></td><td>${Math.round(list.slice(9).reduce((a, o) => a + o.chance, 0) * 1000) / 10}%</td>`;
        $('odds').append(tr);
      }
    }
    /** A bar's colour: the coat that goes by that name. */
    const tint = (name) => {
      if (name.startsWith('Grey')) return '#a9adb4';
      const rn = / roan/.test(name) ? 'Rr' : 'rr';
      const under = name.replace(/^Skewbald \((.*)\)$/, '$1').replace(' roan', '').toLowerCase();
      const k = { chestnut: 'ee Aa', bay: 'Ee Aa', black: 'EE aa', piebald: 'EE aa', palomino: 'ee Aa Cc', buckskin: 'Ee Aa Cc', 'smoky black': 'EE aa Cc', cremello: 'ee Aa CC', perlino: 'Ee Aa CC', 'smoky cream': 'EE aa CC', 'red dun': 'ee Aa cc Dd', dun: 'Ee Aa cc Dd', 'mouse dun': 'EE aa cc Dd', 'palomino dun': 'ee Aa Cc Dd', 'buckskin dun': 'Ee Aa Cc Dd', 'smoky dun': 'EE aa Cc Dd', strawberry: 'ee Aa', blue: 'EE aa' }[under] || 'Ee Aa';
      const [e, a, cr = 'cc', d = 'dd'] = k.split(' ');
      return body(C.look(C.make({ e, a, cr, d, rn }), 5));
    };

    // ---------------------------------------------------------------- mouse, touch and keys
    const held = new Map();
    let grab = null;
    live.addEventListener('pointerdown', (e) => {
      held.set(e.pointerId, [e.clientX, e.clientY]);
      const p = [...held.values()];
      grab = { x: e.clientX, y: e.clientY, yaw: S.yaw, tilt: S.tilt, zoom: S.zoom, gap: p[1] ? Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) : 0 };
      live.setPointerCapture(e.pointerId);
    });
    live.addEventListener('pointermove', (e) => {
      if (!grab || !held.has(e.pointerId)) return;
      held.set(e.pointerId, [e.clientX, e.clientY]);
      const p = [...held.values()];
      if (p[1] && grab.gap) S.zoom = clamp((grab.zoom * grab.gap) / Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]), 0.3, 3);
      else {
        S.yaw = grab.yaw - (e.clientX - grab.x) * 0.008;
        S.tilt = clamp(grab.tilt + (e.clientY - grab.y) * 0.005, -0.4, 1.4);
      }
      S.dirty = true;
    });
    for (const n of ['pointerup', 'pointercancel']) live.addEventListener(n, (e) => (held.delete(e.pointerId), (grab = null)));
    live.addEventListener('wheel', (e) => {
      e.preventDefault();
      S.zoom = clamp(S.zoom * Math.exp(e.deltaY * 0.0012), 0.3, 3);
      S.dirty = true;
    }, { passive: false });
    const KEY = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', ' ': 'jump' };
    live.addEventListener('keydown', (e) => {
      const k = KEY[e.key];
      if (!k || S.mode !== 'ride' || e.ctrlKey || e.altKey || e.metaKey) return;
      e.preventDefault();
      if (k === 'jump' ? !e.repeat : true) keys[k] = 1;
    });
    live.addEventListener('keyup', (e) => KEY[e.key] && KEY[e.key] !== 'jump' && (keys[KEY[e.key]] = 0));
    live.addEventListener('blur', () => Object.assign(keys, { up: 0, down: 0, left: 0, right: 0, jump: 0 }));

    // ---------------------------------------------------------------- go
    let seen = true;
    new IntersectionObserver((e) => (seen = e[0].isIntersecting)).observe(live);
    new ResizeObserver(() => (S.dirty = true)).observe(live.parentElement);
    ride();
    // begin in mid-stride rather than from a standstill
    for (let t = 0; t < 4; t += 1 / 60) direct(1 / 60), cast[0].moves.step(1 / 60);
    S.jumpCut = true;
    mark();
    frame(1 / 60);
    $('wait').hidden = true;
    let last = 0;
    let slow = 0;
    const tick = (now) => {
      requestAnimationFrame(tick);
      const real = (now - last) / 1000;
      last = now;
      if (window.horseStop || !seen || document.hidden || (S.held && !S.dirty)) return;
      S.dirty = false;
      frame(S.held ? 0 : Math.min(0.1, real) * S.rate);
      // drop the resolution on a slow machine rather than the frame rate
      slow = real > 0.034 ? slow + 1 : Math.max(0, slow - 1);
      if (slow > 25 && S.scale > 0.4 && !S.held) {
        S.scale *= 0.8;
        slow = 0;
      }
    };
    requestAnimationFrame(tick);
  }
  try {
    start();
  } catch (e) {
    $('wait').textContent = 'This browser cannot draw the 3D view (it needs WebGL 2). Try Edge or Chrome.';
    $('wait').hidden = false;
    console.error(e);
  }
})();
