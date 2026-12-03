// Ruin Runner: an endless runner along crumbling stone walkways over a jungle abyss. Turn at
// junctions, switch lanes, jump gaps and roots, slide under beams, and keep ahead of the
// boulder. Uses three.js (games/_shared/vendor, MIT).
WorkGames.registerGame('ruin-runner', {
  async mount(root, { signal, storage, exit }) {
    const kit = WorkGames.kit;
    const { h } = WorkGames;
    await Promise.all([kit.css('games/ruin-runner/style.css'), kit.script('games/_shared/vendor/three.min.js')]);
    if (signal.aborted) return null;
    const THREE = window.THREE;

    // ================================================================ tuning
    const LANE_W = 2; // metres between lanes
    const LANES = [-LANE_W, 0, LANE_W];
    const HALF = 3; // walkway half width
    const JUNC = 3; // junction square half size
    const GRAVITY = 32;
    const JUMP_V = 10;
    const SLIDE_TIME = 0.75;
    const START_SPEED = 11;
    const MAX_SPEED = 30;
    const RAMP = 150; // seconds to approach top speed
    const AHEAD = 320; // metres of path kept generated ahead
    const FWD = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // heading -> (x, z)
    const POWER_TIME = { magnet: 10, boost: 5, shield: 14 };

    // ================================================================ DOM
    const app = h('div', { class: 'rr' });
    const canvas = h('canvas', { class: 'rr-canvas' });
    const powersEl = h('div', { class: 'rr-powers' });
    const flashEl = h('div', { class: 'rr-flash' });
    const hintEl = h('div', { class: 'rr-hint' });
    const dangerEl = h('div', { class: 'rr-danger' });
    app.append(canvas, dangerEl, powersEl, flashEl, hintEl);
    root.append(app);
    const hud = kit.hud(root, [
      { id: 'score', label: 'Score', value: '0' },
      { id: 'coins', label: 'Coins', value: '0' },
      { id: 'best', label: 'Best', value: String(storage.get('best', 0)) },
    ]);
    const overlay = kit.overlay(root);

    // ================================================================ renderer
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    } catch (error) {
      console.warn('[ruin-runner] WebGL unavailable', error);
      overlay.show({
        title: '3D graphics are turned off',
        text: 'This game needs WebGL, which this browser or PC has disabled. The other games still work.',
        buttons: [{ label: 'Back to menu', primary: true, onClick: exit }],
      });
      return null;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    const disposables = [];
    const keep = (x) => (disposables.push(x), x);

    const scene = new THREE.Scene();
    const FOG = new THREE.Color(0x10251a);
    scene.background = FOG;
    scene.fog = new THREE.Fog(FOG, 30, 160);
    const camera = new THREE.PerspectiveCamera(64, 1, 0.1, 400);
    scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x1d2b14, 0.95));
    const sun = new THREE.DirectionalLight(0xffe2b0, 0.75);
    sun.position.set(30, 60, 20);
    scene.add(sun);

    // ---------------------------------------------------------------- textures & materials
    function canvasTexture(draw, size = 256) {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      draw(c.getContext('2d'), size);
      const tex = keep(new THREE.CanvasTexture(c));
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      return tex;
    }
    const stoneTex = canvasTexture((g, s) => {
      g.fillStyle = '#8a8170';
      g.fillRect(0, 0, s, s);
      const rows = 4;
      const rh = s / rows;
      for (let r = 0; r < rows; r++) {
        const off = r % 2 ? rh * 0.7 : 0;
        for (let x = -off; x < s; x += rh * 1.4) {
          const shade = 110 + Math.random() * 40;
          g.fillStyle = `rgb(${shade + 12},${shade + 6},${shade - 8})`;
          g.fillRect(x + 3, r * rh + 3, rh * 1.4 - 6, rh - 6);
          for (let k = 0; k < 6; k++) {
            g.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`;
            g.fillRect(x + Math.random() * rh, r * rh + Math.random() * rh, 6 + Math.random() * 14, 3 + Math.random() * 6);
          }
          if (Math.random() < 0.35) {
            g.fillStyle = 'rgba(70,110,50,0.45)'; // moss
            g.beginPath();
            g.arc(x + Math.random() * rh, r * rh + Math.random() * rh, 6 + Math.random() * 10, 0, Math.PI * 2);
            g.fill();
          }
        }
      }
    });
    const mat = (o) => keep(new THREE.MeshLambertMaterial(o));
    const M = {
      stone: mat({ map: stoneTex }),
      stoneDark: mat({ map: stoneTex, color: 0x8a8a8a }),
      junction: mat({ map: stoneTex, color: 0xd8c79a }),
      wall: mat({ map: stoneTex, color: 0xb0a080 }),
      root: mat({ color: 0x5a3b22 }),
      wood: mat({ color: 0x6b4a2b }),
      leaf: mat({ color: 0x2e5a2a }),
      leafDark: mat({ color: 0x1f4120 }),
      trunk: mat({ color: 0x3b2a1a }),
      gold: keep(new THREE.MeshLambertMaterial({ color: 0xffc83d, emissive: 0x6b4a00 })),
      flame: keep(new THREE.MeshBasicMaterial({ color: 0xffa62b })),
      cloth: mat({ color: 0xc8a46a }),
      shirt: mat({ color: 0x5b7f4a }),
      skin: mat({ color: 0xe0ac7e }),
      boot: mat({ color: 0x3a2618 }),
      hat: mat({ color: 0x8b5e34 }),
      abyss: mat({ color: 0x0c1d12 }),
      boulder: mat({ map: stoneTex, color: 0x7d7364 }),
    };
    const POWER_COLORS = { magnet: 0xff4d6d, boost: 0xff9f1c, shield: 0x4cc9f0 };
    const powerMats = Object.fromEntries(Object.entries(POWER_COLORS).map(([k, c]) => [k, keep(new THREE.MeshLambertMaterial({ color: c, emissive: c, emissiveIntensity: 0.6 }))]));

    /** Box with its texture repeated about every 2 m instead of stretched. */
    function stoneBox(w, hgt, len, material) {
      const geo = new THREE.BoxGeometry(w, hgt, len);
      const uv = geo.attributes.uv;
      const pos = geo.attributes.position;
      const norm = geo.attributes.normal;
      for (let i = 0; i < uv.count; i++) {
        const nx = Math.abs(norm.getX(i));
        const ny = Math.abs(norm.getY(i));
        const a = nx > 0.5 ? pos.getZ(i) : pos.getX(i);
        const b = ny > 0.5 ? pos.getZ(i) : pos.getY(i);
        uv.setXY(i, a / 2, b / 2);
      }
      keep(geo);
      return new THREE.Mesh(geo, material);
    }
    const G = {
      coin: keep(new THREE.CylinderGeometry(0.32, 0.32, 0.08, 16).rotateZ(Math.PI / 2)),
      power: keep(new THREE.OctahedronGeometry(0.45)),
      torchPole: keep(new THREE.CylinderGeometry(0.07, 0.09, 1.4, 6)),
      flame: keep(new THREE.ConeGeometry(0.16, 0.42, 6)),
      pillar: keep(new THREE.CylinderGeometry(0.6, 0.8, 40, 8)),
      trunk: keep(new THREE.CylinderGeometry(0.5, 0.8, 46, 6)),
      canopy: keep(new THREE.ConeGeometry(4.5, 9, 7)),
      canopy2: keep(new THREE.IcosahedronGeometry(4, 0)),
      root: keep(new THREE.CylinderGeometry(0.22, 0.28, HALF * 2.1, 7).rotateZ(Math.PI / 2)),
      rubble: keep(new THREE.DodecahedronGeometry(0.42, 0)),
    };

    // Abyss floor far below.
    const abyss = new THREE.Mesh(keep(new THREE.PlaneGeometry(2000, 2000)), M.abyss);
    abyss.rotation.x = -Math.PI / 2;
    abyss.position.y = -45;
    scene.add(abyss);

    // ================================================================ world generation
    let segments = [];
    let segCounter = 0;
    let turnStreak = 0; // consecutive turns in the same direction (never three)

    const rand = (a, b) => a + Math.random() * (b - a);
    const pick = (list) => list[Math.floor(Math.random() * list.length)];

    function weighted(entries) {
      const total = entries.reduce((s, [, w]) => s + w, 0);
      let r = Math.random() * total;
      for (const [v, w] of entries) if ((r -= w) < 0) return v;
      return entries[0][0];
    }

    /** Distance along the whole route to the start of a segment. */
    function addSegment() {
      const prev = segments[segments.length - 1];
      const index = segCounter++;
      let ax = 0;
      let az = 0;
      let d = 0;
      let startDist = 0;
      if (prev) {
        ax = prev.ax + FWD[prev.d][0] * prev.len;
        az = prev.az + FWD[prev.d][1] * prev.len;
        d = (prev.d + prev.turn + 4) % 4;
        startDist = prev.startDist + prev.len;
      }
      const len = index === 0 ? 70 : Math.round(rand(55, 115));
      let turn = Math.random() < 0.5 ? -1 : 1;
      if (prev && turn === prev.turn && turnStreak >= 2) turn = -turn;
      turnStreak = prev && turn === prev.turn ? turnStreak + 1 : 1;
      const seg = { index, ax, az, d, len, turn, startDist, obstacles: [], coins: [], powers: [], group: new THREE.Group() };
      populate(seg);
      build(seg);
      segments.push(seg);
      return seg;
    }

    /** Obstacles, coins and power-ups. Always leaves a way through at the expected speed. */
    function populate(seg) {
      const dist = seg.startDist;
      const expectSpeed = speedAt(timeForDistance(dist)) + 2;
      const minGap = 11 + expectSpeed * 0.62;
      const hard = Math.min(1, dist / 2500);
      let s = seg.index === 0 ? 40 : 16;
      const end = seg.len - JUNC - 14;
      while (s < end) {
        const kind = weighted([
          ['gap', 18],
          ['roots', 18],
          ['beam', 18],
          ['wall', 26 + hard * 10],
          ['rubble', 14],
        ]);
        const o = { kind, s, hit: false };
        if (kind === 'gap') o.len = 3 + hard * 1.2;
        else if (kind === 'wall') {
          const blocked = Math.random() < 0.25 + hard * 0.45 ? 2 : 1;
          const lanes = [0, 1, 2].sort(() => Math.random() - 0.5).slice(0, blocked);
          o.lanes = lanes;
          o.len = 1.6;
        } else if (kind === 'rubble') {
          o.lanes = [Math.floor(Math.random() * 3)];
          o.len = 1;
        } else o.len = kind === 'beam' ? 0.8 : 1.1;
        seg.obstacles.push(o);
        // Coins: a run in a free lane, arcing over jumpable obstacles.
        if (Math.random() < 0.7) {
          const free = [0, 1, 2].filter((l) => !(o.lanes || []).includes(l));
          const lane = o.lanes ? pick(free) : Math.floor(Math.random() * 3);
          const jumpy = kind === 'gap' || kind === 'roots' || (kind === 'rubble' && o.lanes.includes(lane));
          for (let k = -3; k <= 3; k++) {
            const cs = s + k * 1.6;
            if (cs < 6 || cs > seg.len - JUNC - 4) continue;
            const t = (k + 3) / 6;
            const y = jumpy ? 0.8 + Math.sin(t * Math.PI) * 1.2 : kind === 'beam' ? 0.45 : 0.8;
            seg.coins.push({ s: cs, lane, y, got: false });
          }
        }
        s += rand(minGap, minGap + 16 - hard * 6);
      }
      // A power-up now and then, placed between obstacles.
      if (seg.index > 0 && Math.random() < 0.45) {
        const spots = seg.obstacles.map((o, i) => (o.s + (seg.obstacles[i + 1] ? seg.obstacles[i + 1].s : seg.len - 14)) / 2);
        const ps = spots.length ? pick(spots) : seg.len / 2;
        if (ps > 10 && ps < seg.len - 16) {
          const lane = Math.floor(Math.random() * 3);
          const near = seg.obstacles.find((o) => Math.abs(o.s - ps) < 4);
          if (!near) seg.powers.push({ s: ps, lane, kind: pick(['magnet', 'boost', 'shield']), got: false });
        }
      }
    }

    function build(seg) {
      const grp = seg.group;
      grp.position.set(seg.ax, 0, seg.az);
      grp.rotation.y = (-seg.d * Math.PI) / 2;
      // Walkway pieces, split by gaps. Local frame: forward is -z, right is +x.
      const from = seg.index === 0 ? -12 : JUNC;
      const to = seg.len - JUNC;
      const gaps = seg.obstacles.filter((o) => o.kind === 'gap').map((o) => [o.s - o.len / 2, o.s + o.len / 2]);
      let cur = from;
      for (const [a, b] of [...gaps, [to, to]]) {
        if (a > cur + 0.01) {
          const piece = stoneBox(HALF * 2, 1.4, a - cur, M.stone);
          piece.position.set(0, -0.7, -(cur + a) / 2);
          grp.add(piece);
          for (const side of [-1, 1]) {
            const curb = stoneBox(0.35, 0.35, a - cur, M.stoneDark);
            curb.position.set(side * (HALF - 0.17), 0.17, -(cur + a) / 2);
            grp.add(curb);
          }
        }
        cur = Math.max(cur, b);
      }
      // Junction square at the end, walled on the sides you can't take.
      const junction = stoneBox(JUNC * 2, 1.4, JUNC * 2, M.junction);
      junction.position.set(0, -0.7, -seg.len);
      grp.add(junction);
      const far = stoneBox(JUNC * 2 + 0.6, 1.3, 0.6, M.wall);
      far.position.set(0, 0.65, -seg.len - JUNC - 0.3);
      grp.add(far);
      const closed = stoneBox(0.6, 1.3, JUNC * 2, M.wall);
      closed.position.set(-seg.turn * (JUNC + 0.3), 0.65, -seg.len);
      grp.add(closed);
      // Support pillars and torches.
      for (let z = from + 8; z < to; z += 22) {
        if (gaps.some(([a, b]) => z > a - 2 && z < b + 2)) continue;
        const p = new THREE.Mesh(G.pillar, M.stoneDark);
        p.position.set(0, -21, -z);
        grp.add(p);
      }
      let side = 1;
      for (let z = from + 5; z < to - 2; z += 14) {
        if (gaps.some(([a, b]) => z > a - 1 && z < b + 1)) continue;
        const pole = new THREE.Mesh(G.torchPole, M.wood);
        pole.position.set(side * (HALF + 0.1), 0.7, -z);
        const flame = new THREE.Mesh(G.flame, M.flame);
        flame.position.set(side * (HALF + 0.1), 1.6, -z);
        flame.userData.flicker = Math.random() * 10;
        grp.add(pole, flame);
        side = -side;
      }
      // Jungle on both sides.
      for (let k = 0; k < 6; k++) {
        const z = rand(from, to + JUNC);
        const sideX = (Math.random() < 0.5 ? -1 : 1) * rand(10, 22);
        const trunk = new THREE.Mesh(G.trunk, M.trunk);
        trunk.position.set(sideX, -20, -z);
        const top = new THREE.Mesh(Math.random() < 0.5 ? G.canopy : G.canopy2, Math.random() < 0.5 ? M.leaf : M.leafDark);
        top.position.set(sideX, 4 + Math.random() * 3, -z);
        top.rotation.y = Math.random() * 3;
        grp.add(trunk, top);
      }
      // Obstacles.
      for (const o of seg.obstacles) {
        if (o.kind === 'roots') {
          for (const dy of [0.22, 0.48]) {
            const r = new THREE.Mesh(G.root, M.root);
            r.position.set(0, dy, -o.s + (dy > 0.3 ? 0.25 : -0.2));
            r.rotation.x = dy > 0.3 ? 0.15 : -0.1;
            grp.add(r);
          }
        } else if (o.kind === 'beam') {
          const beam = stoneBox(HALF * 2 + 0.8, 0.55, 0.8, M.wall);
          beam.position.set(0, 1.55, -o.s);
          grp.add(beam);
          for (const side2 of [-1, 1]) {
            const post = stoneBox(0.5, 1.9, 0.6, M.wall);
            post.position.set(side2 * (HALF + 0.25), 0.95, -o.s);
            grp.add(post);
          }
        } else if (o.kind === 'wall') {
          for (const lane of o.lanes) {
            const block = stoneBox(LANE_W * 0.92, 2.3, 1.6, M.wall);
            block.position.set(LANES[lane], 1.15, -o.s);
            grp.add(block);
          }
        } else if (o.kind === 'rubble') {
          for (let k = 0; k < 3; k++) {
            const rock = new THREE.Mesh(G.rubble, M.stoneDark);
            rock.position.set(LANES[o.lanes[0]] + rand(-0.45, 0.45), 0.25, -o.s + rand(-0.3, 0.3));
            rock.rotation.set(Math.random() * 3, Math.random() * 3, 0);
            rock.scale.setScalar(rand(0.7, 1.1));
            grp.add(rock);
          }
        }
      }
      for (const c of seg.coins) {
        c.mesh = new THREE.Mesh(G.coin, M.gold);
        c.mesh.position.set(LANES[c.lane], c.y, -c.s);
        grp.add(c.mesh);
      }
      for (const p of seg.powers) {
        p.mesh = new THREE.Mesh(G.power, powerMats[p.kind]);
        p.mesh.position.set(LANES[p.lane], 1, -p.s);
        grp.add(p.mesh);
      }
      scene.add(grp);
    }

    function dropSegment(seg) {
      scene.remove(seg.group);
      seg.group.traverse((o) => {
        // Geometry from stoneBox is per-mesh; shared ones live in G.
        if (o.isMesh && !Object.values(G).includes(o.geometry)) {
          o.geometry.dispose();
          const i = disposables.indexOf(o.geometry);
          if (i >= 0) disposables.splice(i, 1);
        }
      });
    }

    // ================================================================ runner model
    const runnerGroup = new THREE.Group();
    const body = new THREE.Group();
    runnerGroup.add(body);
    const limb = (w, hgt, d, material, x, y) => {
      const pivot = new THREE.Group();
      const m = new THREE.Mesh(keep(new THREE.BoxGeometry(w, hgt, d)), material);
      m.position.y = -hgt / 2;
      pivot.add(m);
      pivot.position.set(x, y, 0);
      body.add(pivot);
      return pivot;
    };
    const torso = new THREE.Mesh(keep(new THREE.BoxGeometry(0.55, 0.65, 0.32)), M.shirt);
    torso.position.y = 1.2;
    body.add(torso);
    const belt = new THREE.Mesh(keep(new THREE.BoxGeometry(0.57, 0.1, 0.34)), M.boot);
    belt.position.y = 0.9;
    body.add(belt);
    const head = new THREE.Mesh(keep(new THREE.SphereGeometry(0.21, 12, 10)), M.skin);
    head.position.y = 1.72;
    body.add(head);
    const brim = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.36, 0.36, 0.04, 16)), M.hat);
    brim.position.y = 1.84;
    const crown = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.19, 0.22, 0.2, 12)), M.hat);
    crown.position.y = 1.95;
    body.add(brim, crown);
    const pack = new THREE.Mesh(keep(new THREE.BoxGeometry(0.4, 0.45, 0.2)), M.cloth);
    pack.position.set(0, 1.25, 0.25);
    body.add(pack);
    const legL = limb(0.2, 0.85, 0.22, M.cloth, -0.14, 0.88);
    const legR = limb(0.2, 0.85, 0.22, M.cloth, 0.14, 0.88);
    const armL = limb(0.14, 0.6, 0.14, M.skin, -0.36, 1.48);
    const armR = limb(0.14, 0.6, 0.14, M.skin, 0.36, 1.48);
    scene.add(runnerGroup);

    const BOULDER_R = 1.7;
    const boulder = new THREE.Mesh(keep(new THREE.IcosahedronGeometry(BOULDER_R, 1)), M.boulder);
    scene.add(boulder);

    // ================================================================ run state
    let state = 'menu'; // menu | running | paused | dying | over
    let run = null;
    let camYaw = 0;
    const camPos = new THREE.Vector3();
    const tmp = new THREE.Vector3();

    function speedAt(t) {
      return START_SPEED + (MAX_SPEED - START_SPEED) * (1 - Math.exp(-t / RAMP));
    }
    /** Rough time to cover a distance (inverse of the speed ramp), for generation. */
    function timeForDistance(dist) {
      let t = 0;
      let d = 0;
      while (d < dist && t < 2000) {
        d += speedAt(t) * 0.5;
        t += 0.5;
      }
      return t;
    }

    function newRun() {
      for (const seg of segments) dropSegment(seg);
      segments = [];
      segCounter = 0;
      turnStreak = 0;
      addSegment();
      while (segments[segments.length - 1].startDist < AHEAD) addSegment();
      run = {
        seg: 0,
        s: 0,
        lane: 1,
        x: 0,
        y: 0,
        vy: 0,
        slide: 0,
        time: 0,
        dist: 0,
        coins: 0,
        speed: START_SPEED,
        queuedTurn: 0,
        lastStumble: -99,
        chase: 0.15, // boulder distance factor: 0 = on your heels
        power: { magnet: 0, boost: 0, shield: 0 },
        phase: 0,
        death: null,
        deathT: 0,
      };
      camYaw = 0;
      placeCamera(1);
      updateHud();
      renderPowers();
    }

    const curSeg = () => segments.find((s) => s.index === run.seg);
    const heading = (d) => (-d * Math.PI) / 2;
    function worldPos(seg, s, x) {
      const [fx, fz] = FWD[seg.d];
      const [rx, rz] = FWD[(seg.d + 1) % 4];
      return [seg.ax + fx * s + rx * x, seg.az + fz * s + rz * x];
    }

    // ================================================================ controls
    function steer(dir) {
      if (state !== 'running') return;
      const seg = curSeg();
      const toJunction = seg.len - run.s;
      const window = Math.max(14, run.speed * 0.6);
      if (dir === seg.turn && toJunction < window && toJunction > -JUNC) {
        run.queuedTurn = dir;
        return;
      }
      run.lane = Math.max(0, Math.min(2, run.lane + dir));
    }
    function jump() {
      if (state !== 'running' || run.y > 0.01 || run.falling) return;
      run.vy = JUMP_V;
      run.slide = 0;
    }
    function slide() {
      if (state !== 'running') return;
      if (run.y > 0.01) run.vy = Math.min(run.vy, -14); // slam down
      run.slide = SLIDE_TIME;
    }

    const keys = kit.keyboard(signal, (event) => {
      if (event.repeat) return;
      const k = event.code;
      if (k === 'Escape' || k === 'KeyP') {
        if (state === 'running') pause();
        return;
      }
      if (overlay.visible) return;
      if (k === 'ArrowLeft' || k === 'KeyA') steer(-1);
      else if (k === 'ArrowRight' || k === 'KeyD') steer(1);
      else if (k === 'ArrowUp' || k === 'KeyW' || k === 'Space') jump();
      else if (k === 'ArrowDown' || k === 'KeyS') slide();
    });
    void keys;
    kit.swipe(canvas, signal, (dir) => {
      if (dir === 'left') steer(-1);
      else if (dir === 'right') steer(1);
      else if (dir === 'up') jump();
      else if (dir === 'down') slide();
    });
    // Mouse drags work like swipes too.
    let dragStart = null;
    canvas.addEventListener('pointerdown', (e) => e.pointerType === 'mouse' && (dragStart = [e.clientX, e.clientY]), { signal });
    window.addEventListener(
      'pointerup',
      (e) => {
        if (!dragStart || e.pointerType !== 'mouse') return;
        const dx = e.clientX - dragStart[0];
        const dy = e.clientY - dragStart[1];
        dragStart = null;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 30) return;
        if (Math.abs(dx) > Math.abs(dy)) steer(dx > 0 ? 1 : -1);
        else if (dy < 0) jump();
        else slide();
      },
      { signal },
    );
    kit.onHide(signal, () => state === 'running' && pause());

    // ================================================================ simulation
    function step(dt) {
      if (state === 'dying') return stepDeath(dt);
      if (state !== 'running') return;
      const r = run;
      r.time += dt;
      const boosting = r.power.boost > 0;
      r.speed = speedAt(r.time) * (boosting ? 1.5 : 1);
      for (const k of Object.keys(r.power)) r.power[k] = Math.max(0, r.power[k] - dt);
      const adv = r.speed * dt;
      r.s += adv;
      r.dist += adv;
      r.phase += adv * 0.95;
      r.chase = Math.min(1, r.chase + dt * 0.12);

      // Lateral and vertical motion.
      const targetX = LANES[r.lane];
      r.x += Math.sign(targetX - r.x) * Math.min(Math.abs(targetX - r.x), dt * 14);
      if (r.y > 0 || r.vy > 0) {
        r.vy -= GRAVITY * dt;
        r.y += r.vy * dt;
        if (r.y <= 0) {
          r.y = 0;
          r.vy = 0;
        }
      }
      if (r.slide > 0) r.slide = Math.max(0, r.slide - dt);

      const seg = curSeg();
      // Turning at the junction.
      if (boosting && seg.len - r.s < 2.5) r.queuedTurn = seg.turn;
      if (r.queuedTurn && r.s >= seg.len - 2.5) return doTurn(seg);
      if (r.s > seg.len + JUNC - 0.4) return die('fell', 'You ran off the edge. Turn at junctions!');

      // Gaps.
      const overGap = seg.obstacles.some((o) => o.kind === 'gap' && Math.abs(r.s - o.s) < o.len / 2 - 0.3);
      if (overGap && r.y <= 0.001) return die('fell', 'You fell into a gap.');

      // Obstacles.
      for (const o of seg.obstacles) {
        if (o.hit || Math.abs(r.s - o.s) > o.len / 2 + 0.3) continue;
        const inLane = (lanes) => lanes.some((l) => Math.abs(r.x - LANES[l]) < LANE_W * 0.72);
        let hit = false;
        let fatal = true;
        if (o.kind === 'roots') hit = r.y < 0.7;
        else if (o.kind === 'beam') hit = r.slide <= 0;
        else if (o.kind === 'wall') hit = inLane(o.lanes);
        else if (o.kind === 'rubble') {
          hit = r.y < 0.5 && inLane(o.lanes);
          fatal = false;
        }
        if (!hit) continue;
        o.hit = true;
        if (boosting) continue;
        if (r.power.shield > 0) {
          r.power.shield = 0;
          flash('Shield saved you!', 'shield');
          renderPowers();
          continue;
        }
        if (fatal) return die('crash', o.kind === 'beam' ? 'You hit a beam. Slide under them!' : o.kind === 'roots' ? 'You tripped on roots. Jump over them!' : 'You ran into a wall.');
        // Stumble: the boulder closes in. Twice in quick succession and it catches you.
        if (r.time - r.lastStumble < 7) return die('caught', 'The boulder caught you.');
        r.lastStumble = r.time;
        r.chase = 0;
        flash('Stumble! Watch out…', 'warn');
      }

      // Coins and power-ups.
      const px = r.x;
      const py = r.y + 0.9;
      for (const c of seg.coins) {
        if (c.got) continue;
        const ds = c.s - r.s;
        const magnet = r.power.magnet > 0 && ds > -1 && ds < 12;
        if (magnet || (Math.abs(ds) < 0.7 && Math.abs(LANES[c.lane] - px) < 0.9 && Math.abs(c.y - py) < 1.1)) {
          c.got = true;
          c.mesh.visible = false;
          r.coins += 1;
        }
      }
      for (const p of seg.powers) {
        if (p.got || Math.abs(p.s - r.s) > 0.9 || Math.abs(LANES[p.lane] - px) > 1) continue;
        p.got = true;
        p.mesh.visible = false;
        r.power[p.kind] = POWER_TIME[p.kind];
        flash({ magnet: 'Coin magnet!', boost: 'Sprint!', shield: 'Shield!' }[p.kind], p.kind);
        renderPowers();
      }
    }

    function doTurn(seg) {
      const r = run;
      const next = segments.find((s) => s.index === seg.index + 1);
      // Re-express the runner's position in the new segment's frame.
      const along = r.s - seg.len;
      const lat = r.x;
      if (seg.turn === 1) {
        r.s = lat;
        r.x = -along;
      } else {
        r.s = -lat;
        r.x = along;
      }
      r.x = Math.max(-LANE_W, Math.min(LANE_W, r.x));
      r.lane = Math.round(r.x / LANE_W) + 1;
      r.seg = next.index;
      r.queuedTurn = 0;
      // Keep the path ahead topped up and drop what's far behind.
      while (segments[segments.length - 1].startDist - (next.startDist + r.s) < AHEAD) addSegment();
      while (segments.length && segments[0].index < r.seg - 1) dropSegment(segments.shift());
    }

    function die(kind, text) {
      state = 'dying';
      run.death = { kind, text };
      run.deathT = 0;
      if (kind === 'fell') run.vy = Math.min(run.vy, 0);
      flash(kind === 'caught' ? 'Caught!' : kind === 'fell' ? 'Aaaah!' : 'Ouch!', 'warn');
    }

    function stepDeath(dt) {
      const r = run;
      r.deathT += dt;
      if (r.death.kind === 'fell') {
        r.vy -= GRAVITY * dt;
        r.y += r.vy * dt;
        r.s += Math.max(0, r.speed * (1 - r.deathT * 2)) * dt;
      } else if (r.death.kind === 'caught') r.chase = Math.max(-0.3, r.chase - dt * 1.5);
      if (r.deathT > 1.3 && state === 'dying') gameOver();
    }

    // ================================================================ HUD & overlays
    const score = () => Math.floor(run.dist) + run.coins * 10;
    function updateHud() {
      hud.set('score', score().toLocaleString('en-US'));
      hud.set('coins', run.coins);
    }

    function renderPowers() {
      const items = Object.entries(run.power)
        .filter(([, t]) => t > 0)
        .map(([k, t]) => h('div', { class: `rr-power rr-power--${k}` }, { magnet: 'Magnet', boost: 'Sprint', shield: 'Shield' }[k], h('span', {}, `${Math.ceil(t)}s`)));
      powersEl.replaceChildren(...items);
    }

    let flashTimer = 0;
    function flash(text, kind) {
      flashEl.textContent = text;
      flashEl.className = `rr-flash is-on rr-flash--${kind}`;
      flashTimer = 1.3;
    }

    function gameOver() {
      state = 'over';
      const sc = score();
      const prev = storage.get('best', 0);
      const record = sc > prev;
      if (record) storage.set('best', sc);
      hud.set('best', Math.max(sc, prev).toLocaleString('en-US'));
      storage.set('coinsTotal', storage.get('coinsTotal', 0) + run.coins);
      overlay.show({
        kicker: record ? 'New best!' : 'Run over',
        title: `${sc.toLocaleString('en-US')} points`,
        text: run.death.text,
        stats: [
          ['Distance', `${Math.floor(run.dist).toLocaleString('en-US')} m`],
          ['Coins', `${run.coins}`],
          ['Top speed', `${Math.round(speedAt(run.time) * 3.6)} km/h`],
        ],
        buttons: [
          { label: 'Run again', primary: true, onClick: start },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function start() {
      newRun();
      overlay.hide();
      state = 'running';
      flash('Run!', 'go');
    }

    function pause() {
      state = 'paused';
      overlay.show({
        title: 'Paused',
        buttons: [
          { label: 'Resume', primary: true, onClick: () => ((state = 'running'), overlay.hide()) },
          { label: 'Restart', onClick: start },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    function showStart() {
      overlay.show({
        title: 'Ruin Runner',
        text: 'Sprint across the ancient walkways and stay ahead of the boulder. Coins are worth 10 points, every metre is worth 1.',
        content: h(
          'ul',
          { class: 'rr-help' },
          h('li', {}, h('b', {}, '← →'), ' or A D: turn at junctions, otherwise change lane'),
          h('li', {}, h('b', {}, '↑'), ' W or Space: jump gaps, roots and rubble'),
          h('li', {}, h('b', {}, '↓'), ' or S: slide under beams'),
          h('li', {}, 'Swiping (or dragging the mouse) works too. Esc pauses.'),
          h('li', {}, 'Stumbling on rubble lets the boulder catch up. Do it twice in a row and it gets you.'),
        ),
        buttons: [
          { label: 'Run', primary: true, onClick: start },
          { label: 'Menu', onClick: exit },
        ],
      });
    }

    // ================================================================ rendering
    function placeCamera(blend) {
      const seg = curSeg();
      const [x, z] = worldPos(seg, run.s, run.x);
      const target = heading(seg.d);
      let diff = target - camYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      camYaw += diff * blend;
      const fx = -Math.sin(camYaw);
      const fz = -Math.cos(camYaw);
      const dying = state === 'dying' && run.death && run.death.kind === 'fell';
      // Lift the camera while the boulder is close so it never blocks the view.
      const lift = (1 - Math.min(1, Math.max(0, run.chase) * 2)) * 1.6;
      const want = tmp.set(x - fx * 6.5, (dying ? 3.6 : 3.4 + lift + run.y * 0.4), z - fz * 6.5);
      camPos.lerp(want, blend === 1 ? 1 : Math.min(1, blend * 1.6));
      camera.position.copy(camPos);
      camera.lookAt(x + fx * 7, dying ? run.y * 0.3 : 1.2 + run.y * 0.3, z + fz * 7);
    }

    function render(dt) {
      if (!run) return;
      const seg = curSeg();
      const r = run;
      const [x, z] = worldPos(seg, r.s, r.x);
      runnerGroup.position.set(x, r.y, z);
      const lean = (LANES[r.lane] - r.x) * -0.08;
      runnerGroup.rotation.set(0, heading(seg.d) + lean, 0);
      // Run cycle, jump tuck and slide.
      const sliding = r.slide > 0 && r.y <= 0.01;
      const air = r.y > 0.01;
      const swing = air ? 0.6 : Math.sin(r.phase) * 0.9;
      legL.rotation.x = air ? -0.9 : swing;
      legR.rotation.x = air ? 0.4 : -swing;
      armL.rotation.x = -swing * 0.9;
      armR.rotation.x = swing * 0.9;
      body.rotation.x = sliding ? -1.15 : state === 'dying' && r.death.kind === 'crash' ? Math.min(1.4, r.deathT * 4) : -0.12;
      body.position.y = sliding ? 0.35 : 0;
      body.position.z = sliding ? 0.4 : 0;
      if (state === 'running') body.position.y += Math.abs(Math.sin(r.phase)) * 0.06;

      // Boulder behind the runner when it's close.
      const gap = 5 + Math.max(0, r.chase) * 14;
      const [bx, bz] = worldPos(seg, r.s - gap, r.x * 0.5);
      boulder.position.set(bx, BOULDER_R, bz);
      boulder.rotation.set(boulder.rotation.x - (r.speed * dt) / BOULDER_R, heading(seg.d), 0, 'YXZ');
      boulder.visible = r.chase < 0.85;
      dangerEl.style.opacity = String(Math.max(0, 0.65 - r.chase) * 1.1);

      // Spin coins and power-ups, flicker torches.
      const t = performance.now() / 1000;
      for (const s2 of segments) {
        for (const c of s2.coins) if (!c.got) c.mesh.rotation.y = t * 3 + c.s;
        for (const p of s2.powers) if (!p.got) (p.mesh.rotation.y = t * 2), (p.mesh.position.y = 1 + Math.sin(t * 3 + p.s) * 0.15);
      }
      placeCamera(Math.min(1, dt * 7));
      renderer.render(scene, camera);
    }

    function resize() {
      const w = root.clientWidth;
      const hgt = root.clientHeight;
      renderer.setSize(w, hgt, false);
      camera.aspect = w / Math.max(1, hgt);
      camera.updateProjectionMatrix();
    }
    const observer = new ResizeObserver(resize);
    observer.observe(root);
    resize();

    let hudTimer = 0;
    kit.loop(signal, (dt) => {
      const steps = Math.ceil(dt / (1 / 120));
      for (let i = 0; i < steps; i++) step(dt / steps);
      if (run && (state === 'running' || state === 'dying')) {
        hudTimer -= dt;
        if (hudTimer <= 0) {
          hudTimer = 0.1;
          updateHud();
          if (Object.values(run.power).some((v) => v > 0) || powersEl.childElementCount) renderPowers();
        }
      }
      if (flashTimer > 0 && (flashTimer -= dt) <= 0) flashEl.classList.remove('is-on');
      // Hint the upcoming turn.
      if (run && state === 'running') {
        const seg = curSeg();
        const toJ = seg.len - run.s;
        const show = toJ < Math.max(22, run.speed * 1.1) && toJ > -JUNC && !run.queuedTurn;
        hintEl.className = `rr-hint${show ? ' is-on' : ''}`;
        hintEl.textContent = seg.turn > 0 ? 'Turn →' : '← Turn';
      } else hintEl.className = 'rr-hint';
      render(dt);
    }).start();

    newRun();
    showStart();

    // ================================================================ debug
    if (/[?&]debug\b/.test(location.search)) {
      /** Perfect-play autopilot: proves the generated path is always passable. */
      function autopilot() {
        const r = run;
        const seg = curSeg();
        if (seg.len - r.s < Math.max(14, r.speed * 0.6) && !r.queuedTurn) steer(seg.turn);
        // Walls the runner is level with, or will be before a lane change finishes: don't cross their lanes yet.
        const crossTime = (LANE_W * 2) / 14;
        const close = seg.obstacles.filter((o) => o.kind === 'wall' && o.s - r.s > -(o.len / 2 + 0.5) && o.s - r.s < o.len / 2 + 0.5 + r.speed * crossTime);
        const pathClear = (to) => close.every((o) => !o.lanes.some((l) => l !== r.lane && l >= Math.min(r.lane, to) && l <= Math.max(r.lane, to)));
        for (const o of seg.obstacles) {
          const d = o.s - r.s;
          if (d < -1 || d > r.speed * 0.9 + 6) continue;
          if (o.kind === 'wall' && o.lanes.includes(r.lane)) {
            const free = [0, 1, 2].filter((l) => !o.lanes.includes(l) && pathClear(l)).sort((a, b) => Math.abs(a - r.lane) - Math.abs(b - r.lane));
            if (free.length) r.lane = free[0];
          }
          if ((o.kind === 'gap' || o.kind === 'roots' || (o.kind === 'rubble' && o.lanes.includes(r.lane))) && d < r.speed * 0.2 + (o.len || 1) / 2 + 0.6 && d > 0) jump();
          if (o.kind === 'beam' && d < r.speed * 0.18 + 0.8 && d > 0) {
            if (r.y > 0.01) continue;
            r.slide = SLIDE_TIME;
          }
        }
      }
      window.__ruinRunner = {
        get run() {
          return run;
        },
        get state() {
          return state;
        },
        get segments() {
          return segments;
        },
        start,
        steer,
        jump,
        slide,
        /** Advance the game by `seconds` without rendering, optionally with the autopilot. */
        simulate(seconds, { auto = true } = {}) {
          const dt = 1 / 120;
          for (let t = 0; t < seconds && (state === 'running' || state === 'dying'); t += dt) {
            if (auto && state === 'running') autopilot();
            step(dt);
          }
          updateHud();
          return { state, dist: Math.round(run.dist), coins: run.coins, speed: Math.round(run.speed), death: run.death && run.death.text, segments: segments.length };
        },
      };
    }

    return () => {
      observer.disconnect();
      if (window.__ruinRunner) delete window.__ruinRunner;
      for (const seg of segments) dropSegment(seg);
      for (const item of disposables) item.dispose && item.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    };
  },
});
