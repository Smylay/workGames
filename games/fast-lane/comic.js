// Fast Lane's main look: an inked cartoon, with a drawing style of its own for every road
// (games/_shared/ink.js).
//
// This file only draws. The rules, the shape of the road, the camera and the menus are in game.js,
// which passes in what a look needs as `G` and uses the parts returned at the bottom. classic.js is
// the other look and returns the same parts, so anything added to one has to be added to both.
(function () {
  'use strict';
  const WG = window.WorkGames;
  const looks = WG.fastLaneLooks || (WG.fastLaneLooks = {});

  looks.comic = function (G) {
    // The road, the rules' numbers and small helpers. Anything that changes during a run is read
    // from G when it is needed: G.map, G.run, G.state, G.prefs, G.forks, G.tunnels, G.works.
    const { THREE, root, CHUNK, STEP, DASH, ROAD_TEX, EDGE, SEA_Y, GRIP, MAX_CONES, VEH, X, DEG, clamp, lerp, mulberry, hash2, noise2 } = G;
    const { at, yawAt, rdx, ry, bridgeS, forkAt, forkO, inFork, inTunnel } = G;
    const { LOOKS, SCENES, FONT, theme: applyTheme } = WG.ink;

    // Right-hand drive, because these roads keep left. The interior itself is games/_shared/cockpit.js.
    const cockpit = WG.cockpit({ kind: 'street', hand: 'right' });
    let dialMax = 400;
    /** The dial reads to 400 km/h, or further on a faster custom road. */
    function setDial(maxKmh) {
      const top = maxKmh <= 380 ? 400 : Math.ceil((maxKmh * 1.05) / 200) * 200;
      if (top === dialMax) return;
      dialMax = top;
      cockpit.dial(top);
    }

    // ================================================================ renderer
    const { canvas, renderer } = G.newRenderer({ antialias: false });
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const disposables = [];
    const keep = (x) => (disposables.push(x), x);
    let mapDisposables = [];
    const keepMap = (x) => (mapDisposables.push(x), x);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(66, 1, 0.15, 3200);
    scene.add(camera);
    const ink = WorkGames.ink.create(THREE, renderer);
    scene.add(ink.sky);
    const cars = WorkGames.toonCars(THREE);

    // ---------------------------------------------------------------- colours & textures
    // Colours, shapes and scenery props shared with Apex Circuit.
    const kitS = WorkGames.toonScenery(THREE);
    const { C, mix, shade, pick, T, builder, quad, addGeo, box, geoFrom, pine, leafy, bush, boulder, cactus } = kitS;
    keep(kitS);
    // The scenery colours of the current road, as [r, g, b] (or lists of them).
    let PAL = null;
    const setPalette = (theme) => (PAL = kitS.setPalette(theme));

    function canvasTex(w, hgt, draw, { repeat = false, keepFn = keep } = {}) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = hgt;
      draw(c.getContext('2d'), w, hgt);
      const tex = keepFn(new THREE.CanvasTexture(c));
      if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = Math.min(8, maxAniso);
      return tex;
    }
    // A pool of lamplight: two hard-edged discs, like cut paper.
    const poolTex = canvasTex(128, 128, (g, s) => {
      for (const [r, a] of [[0.49, 0.4], [0.34, 0.55]]) {
        g.fillStyle = `rgba(255,255,255,${a})`;
        g.beginPath();
        g.arc(s / 2, s / 2, s * r, 0, 7);
        g.fill();
      }
    });
    const arrowTex = [-1, 1].map((dir) =>
      canvasTex(128, 128, (g, s) => {
        g.fillStyle = '#0a0a0a';
        g.fillRect(0, 0, s, s);
        g.fillStyle = '#ffb31a';
        g.save();
        g.translate(s / 2, s / 2);
        g.scale(dir, 1);
        g.beginPath();
        g.moveTo(-44, 0);
        g.lineTo(-6, -36);
        g.lineTo(-6, -14);
        g.lineTo(42, -14);
        g.lineTo(42, 14);
        g.lineTo(-6, 14);
        g.lineTo(-6, 36);
        g.closePath();
        g.fill();
        g.restore();
      }),
    );
    const forkSignTex = canvasTex(256, 256, (g, s) => {
      g.fillStyle = '#1d4fa5';
      g.fillRect(0, 0, s, s);
      g.strokeStyle = '#f4f4f0';
      g.lineWidth = 8;
      g.strokeRect(10, 10, s - 20, s - 20);
      g.lineWidth = 20;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(s / 2, 225);
      g.lineTo(s / 2, 140);
      g.lineTo(70, 70);
      g.moveTo(s / 2, 140);
      g.lineTo(s - 70, 70);
      g.stroke();
      g.fillStyle = '#f4f4f0';
      for (const [x, dir] of [[62, -1], [s - 62, 1]]) {
        g.beginPath();
        g.moveTo(x - dir * 4, 42);
        g.lineTo(x + dir * 30, 40 + 6);
        g.lineTo(x - dir * 2, 86);
        g.closePath();
        g.fill();
      }
    });
    const worksSignTex = canvasTex(256, 256, (g, s) => {
      g.fillStyle = '#f2f2ee';
      g.fillRect(0, 0, s, s);
      g.fillStyle = '#e0262e';
      g.beginPath();
      g.moveTo(s / 2, 18);
      g.lineTo(s - 30, 150);
      g.lineTo(30, 150);
      g.closePath();
      g.fill();
      g.fillStyle = '#f2f2ee';
      g.beginPath();
      g.moveTo(s / 2, 50);
      g.lineTo(s - 62, 132);
      g.lineTo(62, 132);
      g.closePath();
      g.fill();
      g.fillStyle = '#111';
      g.font = `italic 900 70px ${FONT}`;
      g.textAlign = 'center';
      g.fillText('!', s / 2, 126);
      g.font = `italic 900 40px ${FONT}`;
      g.fillText('LANE', s / 2, 196);
      g.fillText('CLOSED', s / 2, 232);
    });
    const NEON_SIGNS = [
      ['VOLTA', '#ff2f9e'],
      ['NOODLES 24H', '#21e0ff'],
      ['HOTEL ORBIT', '#ffd02e'],
      ['ZIPP', '#35ff9e'],
      ['MEGABYTE', '#b78bff'],
      ['ARCADE', '#ff7a4d'],
    ];
    const neonTex = NEON_SIGNS.map(([text, color]) =>
      canvasTex(512, 256, (g, w, hgt) => {
        g.fillStyle = '#120a30';
        g.fillRect(0, 0, w, hgt);
        g.strokeStyle = color;
        g.lineWidth = 14;
        g.strokeRect(20, 20, w - 40, hgt - 40);
        g.font = `italic 900 ${text.length > 8 ? 72 : 112}px ${FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineJoin = 'round';
        g.lineWidth = 16;
        g.strokeText(text, w / 2, hgt / 2 + 6);
        g.fillStyle = '#ffffff';
        g.fillText(text, w / 2, hgt / 2 + 6);
      }),
    );

    // ---------------------------------------------------------------- materials
    // All cel-shaded by ink.js, which also reads the outlines off them.
    const both = THREE.DoubleSide;
    const sign = (map) => ink.mat({ map, glow: 0.75, hatch: 0.4, grime: 0.6, spot: 0 });
    const lit = (map) => ink.mat({ map, kind: 'glow', spot: 1 });
    const MAT = {
      solid: ink.mat({ vertexColors: true, side: both }),
      rock: ink.mat({ vertexColors: true, side: both, paint: 'strata', uv: 0.07 }),
      terrain: ink.mat({ vertexColors: true, side: both, kind: 'ground', paint: 'terrain', uv: 4, hatch: 0.5, grime: 0 }),
      glow: ink.mat({ vertexColors: true, kind: 'glow', spot: 1 }),
      road: ink.mat({ map: poolTex, kind: 'ground', id: 7, paint: 'road', a: new THREE.Vector3(16, ROAD_TEX, 1), side: both, hatch: 0, grime: 0 }),
      win: ink.mat({ vertexColors: true, side: both, paint: 'windows', uv: 28, grime: 0.4 }),
      pool: ink.wash({ map: poolTex, color: '#ffffff', opacity: 1, add: true, vertexColors: true }),
      backdrop: ink.mat({ vertexColors: true, side: both, fog: 'back', hatch: 0.6, grime: 0 }),
      backdropRock: ink.mat({ vertexColors: true, side: both, fog: 'back', paint: 'strata', uv: 0.012, hatch: 0.6, grime: 0 }),
      backdropWin: ink.mat({ vertexColors: true, side: both, fog: 'back', paint: 'windows', uv: 110, hatch: 0, grime: 0 }),
      backdropGlow: ink.mat({ vertexColors: true, kind: 'glow', fog: 'none', spot: 1 }),
      floor: ink.mat({ kind: 'ground', paint: 'floor', hatch: 0, grime: 0 }),
      sea: ink.mat({ kind: 'ground', id: 10, paint: 'sea', hatch: 0, grime: 0 }),
      car: ink.mat({ vertexColors: true, shine: 1 }),
      hero: ink.mat({ vertexColors: true, kind: 'hero', shine: 1, spot: 1 }),
      heroGlow: ink.mat({ vertexColors: true, kind: 'hero', glow: 1, spot: 1 }),
      indicator: ink.mat({ color: '#ffa31a', kind: 'glow', spot: 1 }),
      shadow: ink.wash({ color: '#0c0a1c', opacity: 0.42 }),
      cone: ink.mat({ vertexColors: true, side: both, spot: 1 }),
      worksSign: sign(worksSignTex),
      forkSign: sign(forkSignTex),
      arrows: arrowTex.map(lit),
      neon: neonTex.map(lit),
      signs: [0, 1, 2].map(() => sign(worksSignTex)),
    };
    const PLANE = {
      sign: keep(new THREE.PlaneGeometry(7.6, 3.8)),
      neon: keep(new THREE.PlaneGeometry(11, 5.5)),
      works: keep(new THREE.PlaneGeometry(2.4, 2.4)),
      arrow: keep(new THREE.PlaneGeometry(1.7, 1.7)),
      indicator: keep(new THREE.BoxGeometry(0.24, 0.2, 0.06)),
      // A unit square with well-rounded corners, laid flat.
      shadow: keep(
        new THREE.ShapeGeometry(
          new THREE.Shape(
            Array.from({ length: 28 }, (_, i) => {
              const a = (i / 28) * Math.PI * 2;
              const q = (v) => Math.sign(v) * Math.sqrt(Math.abs(v)) * 0.5;
              return new THREE.Vector2(q(Math.cos(a)), q(Math.sin(a)));
            }),
          ),
        ).rotateX(-Math.PI / 2),
      ),
    };

    // ---------------------------------------------------------------- merged scenery
    // Everything static is merged into a few vertex-coloured meshes per chunk (see toon-scenery.js).
    function meshesFrom(B, group, mats = MAT) {
      const geos = [];
      for (const key of ['solid', 'rock', 'terrain', 'glow', 'road', 'win', 'pool']) {
        if (!B[key].p.length) continue;
        const geo = geoFrom(B[key]);
        geos.push(geo);
        group.add(new THREE.Mesh(geo, mats[key]));
      }
      return geos;
    }

    // ---------------------------------------------------------------- vehicle models
    // The models come from games/_shared/toon-cars.js, built to the sizes in VEH.
    const K = { white: C('#fbfaf6'), black: C('#16151b'), hazard: C('#ffc21a'), warm: C('#fff0c8') };
    // Paint is picked by number, so a car keeps its place in the list whichever look draws it.
    const CAR_PAINT = ['#f4f1e8', '#e23b3b', '#2f6fe0', '#ffc22e', '#2aa58a', '#ff7f3a', '#8a4fd0', '#36b0e6', '#5a6272', '#e85a9a', '#6ab03c', '#2b3550'];
    const CAB_PAINT = ['#e23b3b', '#2f6fe0', '#ffc22e', '#2f8f5a', '#f4f1e8', '#ff7f3a', '#5a4fc0'];
    const BOX_PAINT = ['#f8f5ec', '#dfe6f2', '#fbf0d6', '#8fc6ee', '#f2a45a', '#a8d88a'];
    const vehCache = new Map();
    function vehicleGeo(type, paint, trim) {
      const key = `${type}|${paint}|${trim}`;
      let v = vehCache.get(key);
      if (!v) {
        v = cars.traffic(type, VEH[type], paint, trim);
        keep(v.solid);
        keep(v.glow);
        vehCache.set(key, v);
      }
      return v;
    }
    /** A vehicle: `paint` is ['car' or 'cab', number], `trim` a number or null, `side` which way a works truck points. */
    function vehicle(type, paint, trim, side) {
      const v = vehicleGeo(type, (paint[0] === 'cab' ? CAB_PAINT : CAR_PAINT)[paint[1]], trim == null ? 0 : BOX_PAINT[trim]);
      const def = VEH[type];
      const group = new THREE.Group();
      group.rotation.order = 'YXZ';
      const shadow = new THREE.Mesh(PLANE.shadow, MAT.shadow);
      shadow.scale.set(def.w + 0.75, 1, def.l + 0.5);
      shadow.position.set(0.2, 0.03, 0);
      group.add(shadow, new THREE.Mesh(v.solid, MAT.car), new THREE.Mesh(v.glow, MAT.glow));
      const ind = [-1, 1].map((side) => {
        const m = new THREE.Mesh(PLANE.indicator, MAT.indicator);
        m.position.set(side * v.ind[0], v.ind[1], v.ind[2]);
        m.visible = false;
        group.add(m);
        return m;
      });
      let arrow = null;
      if (v.arrow) {
        arrow = new THREE.Mesh(PLANE.arrow, MAT.arrows[0]);
        arrow.position.set(v.arrow[0], v.arrow[1], v.arrow[2] + 0.08);
        group.add(arrow);
      }
      scene.add(group);
      return { group, ind, arrow };
    }

    // Player car.
    // Modelled wider than its collision box, so it is narrowed to suit the lanes.
    const player = (() => {
      const m = cars.hero('street', { paint: '#ff6a14', stripe: '#1a1822', accent: '#ffc21a' });
      for (const g of [m.body, m.glow, m.front, m.rear]) keep(g);
      const group = new THREE.Group();
      group.rotation.order = 'YXZ';
      const body = new THREE.Group();
      body.rotation.order = 'YXZ';
      body.scale.set(0.9, 0.96, 1);
      group.add(body);
      body.add(new THREE.Mesh(m.body, MAT.hero), new THREE.Mesh(m.glow, MAT.heroGlow));
      const wheels = [];
      for (const [part, axle] of [['front', m.axles.front], ['rear', m.axles.rear]]) {
        for (const side of [-1, 1]) {
          const hub = new THREE.Group(); // steers
          const spin = new THREE.Group(); // rolls
          const mesh = new THREE.Mesh(m[part], MAT.hero);
          if (side < 0) mesh.rotation.y = Math.PI;
          spin.add(mesh);
          hub.add(spin);
          hub.position.set(side * axle.x, axle.r, axle.z);
          body.add(hub);
          wheels.push({ hub, spin, r: axle.r, front: part === 'front' });
        }
      }
      const shadow = new THREE.Mesh(PLANE.shadow, MAT.shadow);
      shadow.scale.set(2.6, 1, 4.7);
      shadow.position.set(0.2, 0.03, 0);
      group.add(shadow);
      scene.add(group);
      return { group, body, wheels };
    })();

    // Cones live in one instanced mesh so a lane closure is a single draw call.
    const coneGeo = (() => {
      const B = builder();
      addGeo(B, 'solid', T.box, 0, 0.04, 0, 0.5, 0.08, 0.5, 0, C('#2a2733'));
      addGeo(B, 'solid', T.cone, 0, 0.48, 0, 0.23, 0.86, 0.23, 0, C('#ff6a14'));
      addGeo(B, 'solid', T.mesa, 0, 0.46, 0, 0.165, 0.18, 0.165, 0, C('#ffffff'));
      return keep(geoFrom(B.solid));
    })();
    const coneMesh = new THREE.InstancedMesh(coneGeo, MAT.cone, MAX_CONES);
    coneMesh.count = 0;
    coneMesh.frustumCulled = false;
    scene.add(coneMesh);

    // ---------------------------------------------------------------- themes
    const ground = (side, d, s) => at(s, (side < 0 ? X.uL - 0.35 : X.on1 + 0.35) + side * d, THEME.height(side, d, s));
    function lampPost(B, s, u, armDir, rnd, double) {
      const p = at(s, u, 0);
      const yaw = yawAt(s);
      addGeo(B, 'solid', T.pole, p[0], p[1] + 5, p[2], 0.17, 10, 0.17, 0, PAL.post);
      for (const dir of double ? [-1, 1] : [armDir]) {
        const a = at(s, u + dir * 1.2, 9.9);
        box(B, 'solid', a[0], a[1], a[2], 2.4, 0.2, 0.2, PAL.post, yaw);
        const hd = at(s, u + dir * 2.3, 9.7);
        box(B, 'glow', hd[0], hd[1], hd[2], 1, 0.24, 0.5, K.warm, yaw);
        // A pool of light on the road under the lamp.
        const c = [at(s - 9, u + dir * 2.3 - 9, 0.04), at(s - 9, u + dir * 2.3 + 9, 0.04), at(s + 9, u + dir * 2.3 + 9, 0.04), at(s + 9, u + dir * 2.3 - 9, 0.04)];
        quad(B, 'pool', c[0], c[1], c[2], c[3], [0.42, 0.24, 0.3], [0, 0], [1, 0], [1, 1], [0, 1]);
      }
      void rnd;
    }
    function building(B, s, side, d, fw, fd, hgt, tint, rnd) {
      const dx = rdx(s);
      const n = Math.sqrt(1 + dx * dx);
      const R = [1 / n, dx / n];
      const F = [dx / n, -1 / n];
      const c = ground(side, d + fd / 2, s);
      const y0 = c[1];
      const y1 = y0 + hgt;
      const corner = (a, b) => [c[0] + R[0] * b + F[0] * a, c[2] + R[1] * b + F[1] * a];
      const pts = [corner(-fw / 2, -fd / 2), corner(-fw / 2, fd / 2), corner(fw / 2, fd / 2), corner(fw / 2, -fd / 2)];
      const lens = [fd, fw, fd, fw];
      let uAcc = rnd() * 4;
      for (let i = 0; i < 4; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % 4];
        const u0 = uAcc;
        const u1 = uAcc + lens[i] / 28;
        uAcc = u1;
        quad(B, 'win', [a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], tint, [u0, 0], [u1, 0], [u1, hgt / 28], [u0, hgt / 28]);
      }
      quad(B, 'solid', [pts[0][0], y1, pts[0][1]], [pts[1][0], y1, pts[1][1]], [pts[2][0], y1, pts[2][1]], [pts[3][0], y1, pts[3][1]], shade(tint, 0.6));
      // Neon tube round the roof line of some blocks, or a crown and mast on the tall ones.
      const trim = rnd();
      if (trim < 0.4) {
        const col = pick(PAL.neon, rnd);
        for (let i = 0; i < 4; i++) {
          const a = pts[i];
          const b = pts[(i + 1) % 4];
          quad(B, 'glow', [a[0], y1 - 1.6, a[1]], [b[0], y1 - 1.6, b[1]], [b[0], y1 - 0.7, b[1]], [a[0], y1 - 0.7, a[1]], col);
        }
      }
      if (hgt > 90) {
        box(B, 'solid', c[0], y1 + 2, c[2], fw * 0.5, 4, fd * 0.5, shade(tint, 0.8));
        addGeo(B, 'solid', T.pole, c[0], y1 + 10, c[2], 0.35, 14, 0.35, 0, PAL.post);
        box(B, 'glow', c[0], y1 + 17.5, c[2], 1.4, 1.4, 1.4, C('#ff2a35'));
      }
    }

    // Ground colour. Broad stripes across the direction of travel flick past underfoot, which is
    // one of the oldest and best tricks for making speed feel fast.
    function land(side, d, s, near = 40) {
      if (d < 2) return PAL.bank;
      const stripe = Math.floor(s / 20) % 2 === 0;
      if (d < near) return stripe ? PAL.land[0] : mix(PAL.land[0], PAL.land[1], 0.7);
      return d < near * 2.4 ? PAL.land[1] : PAL.land[0];
    }
    const THEMES = {
      forest: {
        D: [0, 2, 5, 9, 15, 24, 36, 52, 75, 105, 145, 200, 270, 360],
        height(side, d, s) {
          if (d < 2) return -0.25;
          const nz = noise2(s * 0.012 + side * 50, d * 0.04);
          return (d - 2) * 0.1 + nz * 5 * Math.min(1, d / 30) + Math.max(0, d - 90) * 0.28;
        },
        color: (side, d, hgt, slope, s) => land(side, d, s),
        decor(B, s0, s1, rnd, dens) {
          for (const side of [-1, 1]) {
            for (let i = 0; i < 22 * dens; i++) {
              const s = s0 + rnd() * CHUNK;
              const d = 5 + Math.pow(rnd(), 1.5) * 220;
              const p = ground(side, d, s);
              if (rnd() < 0.8) pine(B, p, 9 + rnd() * 11, pick(PAL.leaf, rnd));
              else leafy(B, p, 8 + rnd() * 6, pick(PAL.leafy, rnd));
            }
            for (let i = 0; i < 5 * dens; i++) bush(B, ground(side, 3.5 + rnd() * 26, s0 + rnd() * CHUNK), 0.7 + rnd() * 0.9, pick(PAL.leafy, rnd), rnd);
            if (rnd() < 0.5) boulder(B, ground(side, 4 + rnd() * 30, s0 + rnd() * CHUNK), 1 + rnd() * 1.3, rnd);
          }
          // A few shrubs in the central reservation.
          for (let i = 0; i < 4 * dens; i++) bush(B, at(s0 + rnd() * CHUNK, lerp(X.uR + 1.5, X.on0 - 1.5, rnd()), 0), 0.7 + rnd() * 0.4, pick(PAL.leaf, rnd), rnd);
        },
      },
      coast: {
        D: [0, 2, 5, 7, 9, 13, 18, 26, 40, 60, 90, 140, 200, 280],
        height(side, d, s) {
          const nz = noise2(s * 0.015 + side * 9, d * 0.05);
          if (side < 0) {
            const sea = SEA_Y - 3 - ry(s);
            if (d <= 7) return -0.15 + d * 0.02;
            if (d >= 13) return sea;
            return lerp(0, sea, (d - 7) / 6) + nz;
          }
          if (d < 3) return 0;
          if (d < 9) return (d - 3) * 0.25;
          if (d < 18) return 1.5 + (d - 9) * 2.6 + nz * 1.5;
          return 25 + (d - 18) * 0.06 + noise2(s * 0.01, d * 0.03) * 5;
        },
        color(side, d, hgt, slope, s) {
          // Chalk cliffs, in bands.
          if (slope > 1.2) return Math.floor(d) % 2 ? PAL.bank : shade(PAL.bank, 0.9);
          if (side < 0 && d > 12) return PAL.rock;
          return d < 2 ? PAL.land[1] : land(side, d, s, 12);
        },
        decor(B, s0, s1, rnd, dens) {
          // Fence posts along the cliff edge, rocks in the surf, cottages and trees on top.
          for (let s = Math.ceil(s0 / 5) * 5; s < s1; s += 5) {
            const p = ground(-1, 5.5, s);
            addGeo(B, 'solid', T.box, p[0], p[1] + 0.55, p[2], 0.2, 1.1, 0.2, 0, K.white);
          }
          for (let i = 0; i < 3 * dens; i++) {
            const p = at(s0 + rnd() * CHUNK, X.uL - 14 - rnd() * 40, 0);
            boulder(B, [p[0], SEA_Y, p[2]], 2 + rnd() * 3, rnd);
          }
          for (let i = 0; i < 9 * dens; i++) bush(B, ground(1, 20 + rnd() * 200, s0 + rnd() * CHUNK), 1.2 + rnd(), pick(PAL.leafy, rnd), rnd);
          for (let i = 0; i < 5 * dens; i++) leafy(B, ground(1, 19 + rnd() * 120, s0 + rnd() * CHUNK), 7 + rnd() * 6, pick(PAL.leaf, rnd));
          for (let i = 0; i < 3 * dens; i++) bush(B, ground(1, 3.5 + rnd() * 5, s0 + rnd() * CHUNK), 0.6 + rnd() * 0.5, pick(PAL.leafy, rnd), rnd);
          if (rnd() < 0.4 * dens) {
            const s = s0 + rnd() * CHUNK;
            const p = ground(1, 26 + rnd() * 60, s);
            const yaw = yawAt(s) + (rnd() - 0.5) * 0.6;
            box(B, 'solid', p[0], p[1] + 2.4, p[2], 10, 4.8, 7, K.white, yaw);
            const roof = pick([C('#ff5a4a'), C('#3f7df0'), C('#ff8f3a')], rnd);
            for (const dir of [-1, 1]) addGeo(B, 'solid', T.box, p[0] + Math.sin(yaw) * dir * 1.8, p[1] + 5.9, p[2] + Math.cos(yaw) * dir * 1.8, 10.8, 0.4, 4.4, yaw, roof, dir * 0.6);
            box(B, 'solid', p[0] + 2.5, p[1] + 7, p[2], 1.2, 2.6, 1.2, PAL.rock, yaw);
          }
        },
      },
      desert: {
        D: [0, 2, 6, 12, 20, 32, 50, 75, 110, 160, 230, 320],
        height(side, d, s) {
          if (d < 2) return -0.1;
          return noise2(s * 0.008 + side * 31, d * 0.02) * 2.2 - 0.3;
        },
        color: (side, d, hgt, slope, s) => land(side, d, s, 32),
        decor(B, s0, s1, rnd, dens) {
          for (const side of [-1, 1]) {
            for (let i = 0; i < 5 * dens; i++) cactus(B, ground(side, 6 + rnd() * 160, s0 + rnd() * CHUNK), 3 + rnd() * 5, rnd);
            for (let i = 0; i < 8 * dens; i++) {
              const p = ground(side, 3 + rnd() * 200, s0 + rnd() * CHUNK);
              if (rnd() < 0.4) boulder(B, p, 1.4 + rnd() * 2.4, rnd);
              else bush(B, p, 0.5 + rnd() * 0.4, pick(PAL.leafy, rnd), rnd);
            }
          }
          // Telegraph poles with sagging wires.
          for (let s = Math.ceil(s0 / 45) * 45; s < s1; s += 45) {
            const p = ground(-1, 10, s);
            const q = ground(-1, 10, s + 45);
            const yaw = yawAt(s);
            addGeo(B, 'solid', T.pole, p[0], p[1] + 4.5, p[2], 0.2, 9, 0.2, 0, PAL.trunk);
            for (const y of [8.4, 7.4]) box(B, 'solid', p[0], p[1] + y, p[2], 2.8, 0.22, 0.22, PAL.trunk, yaw);
            for (const x of [-1.2, 1.2]) {
              for (let i = 0; i < 4; i++) {
                const w = (t) => [lerp(p[0], q[0], t) + x, lerp(p[1], q[1], t) + 8.6 - 4 * t * (1 - t) * 1.2, lerp(p[2], q[2], t)];
                const a = w(i / 4);
                const b = w((i + 1) / 4);
                quad(B, 'solid', a, b, [b[0], b[1] + 0.07, b[2]], [a[0], a[1] + 0.07, a[2]], PAL.trunk);
              }
            }
          }
          for (let i = 0; i < 3 * dens; i++) bush(B, at(s0 + rnd() * CHUNK, lerp(X.uR + 1.5, X.on0 - 1.5, rnd()), 0), 0.5, pick(PAL.leafy, rnd), rnd);
          if (rnd() < 0.16) {
            const side = rnd() < 0.5 ? -1 : 1;
            const s = s0 + rnd() * CHUNK;
            const p = ground(side, 120 + rnd() * 110, s);
            const w = 26 + rnd() * 34;
            const hh = 40 + rnd() * 50;
            addGeo(B, 'rock', T.mesa, p[0], p[1] + hh / 2 - 2, p[2], w, hh, w * 0.8, rnd() * 3, K.white);
            addGeo(B, 'rock', T.mesa, p[0], p[1] + 5, p[2], w * 1.35, 14, w * 1.15, rnd() * 3, K.white);
          }
        },
      },
      alpine: {
        D: [0, 2, 4, 7, 11, 16, 23, 32, 45, 62, 85, 115, 155, 210, 280],
        height(side, d, s) {
          if (d < 2) return -0.1;
          const x = d - 2;
          return 0.32 * Math.pow(x, 1.3) + noise2(s * 0.01 + side * 13, d * 0.025) * 9 * Math.min(1, x / 25);
        },
        color(side, d, hgt, slope, s) {
          const n = hash2(Math.floor(s / 10) + side * 3, Math.floor(d / 8));
          if (slope > 1.05 && n > 0.55) return PAL.rock;
          return d < 2 ? PAL.land[1] : land(side, d, s, 20);
        },
        decor(B, s0, s1, rnd, dens) {
          for (const side of [-1, 1]) {
            for (let i = 0; i < 17 * dens; i++) {
              const s = s0 + rnd() * CHUNK;
              const d = 6 + Math.pow(rnd(), 1.4) * 140;
              if (d < 45 && inTunnel(s, 20)) continue;
              pine(B, ground(side, d, s), 7 + rnd() * 9, pick(PAL.leaf, rnd), true);
            }
            for (let i = 0; i < 3 * dens; i++) {
              const p = ground(side, 8 + rnd() * 120, s0 + rnd() * CHUNK);
              const r = 2 + rnd() * 3;
              boulder(B, p, r, rnd);
              addGeo(B, 'solid', T.blob, p[0], p[1] + r * 0.8, p[2], r * 0.95, r * 0.42, r * 0.95, 0, K.white);
            }
          }
          for (let s = Math.ceil(s0 / 25) * 25; s < s1; s += 25) {
            if (inTunnel(s)) continue;
            const p = at(s, X.uL - 0.7, 0);
            for (let i = 0; i < 4; i++) addGeo(B, 'solid', T.box, p[0], p[1] + 0.25 + i * 0.5, p[2], 0.17, 0.5, 0.17, 0, i % 2 ? PAL.kerb[0] : K.white);
          }
        },
      },
      city: {
        D: [0, 1.0, 1.05, 8, 25, 55, 100, 160, 240, 330],
        height(side, d) {
          return d <= 1.0 ? 0 : -18;
        },
        color(side, d, hgt, slope, s) {
          if (slope > 3) return PAL.concrete;
          return mix(PAL.land[0], PAL.land[1], hash2(Math.floor(s / 20) + side, Math.floor(d / 10)));
        },
        decor(B, s0, s1, rnd, dens) {
          for (const side of [-1, 1]) {
            for (let i = 0; i < 3 * dens; i++) {
              const s = s0 + rnd() * CHUNK;
              const d = 12 + Math.pow(rnd(), 0.8) * 210;
              const hgt = 22 + Math.pow(rnd(), 2) * 150 + d * 0.15;
              building(B, s, side, d, 16 + rnd() * 20, 16 + rnd() * 20, hgt, shade(pick(PAL.tower, rnd), 0.85 + rnd() * 0.3), rnd);
            }
          }
          for (let s = Math.ceil(s0 / 40) * 40; s < s1; s += 40) {
            lampPost(B, s, X.uL - 0.4, 1, rnd, false);
            lampPost(B, s + 20, X.uR + 0.3, 0, rnd, true);
            lampPost(B, s, X.on1 + 0.4, -1, rnd, false);
          }
          for (let s = Math.ceil(s0 / 30) * 30; s < s1; s += 30) {
            for (const u of [0, (X.on0 + X.on1) / 2]) {
              const p = at(s, u, -9.3);
              box(B, 'solid', p[0], p[1], p[2], 3, 17.4, 2, PAL.bank, yawAt(s));
            }
          }
          // Neon tubes along the deck edges: a dash of light every few metres.
          for (let s = Math.ceil(s0 / 10) * 10; s < s1; s += 10) {
            const col = PAL.neon[Math.abs(Math.floor(s / 200)) % 2];
            for (const u of [X.uL - 0.12, X.on1 + 0.12]) {
              const a = at(s, u, 0.62);
              const b = at(s + 5.5, u, 0.62);
              quad(B, 'glow', a, b, [b[0], b[1] + 0.16, b[2]], [a[0], a[1] + 0.16, a[2]], col);
            }
          }
          for (let s = s0; s < s1 - 1e-6; s += STEP) {
            const f = G.forks.length ? forkAt(s) || forkAt(s + STEP) : null;
            const spans = f ? [[X.uL - 1.1, f.uB - 1e-4], [f.uB + 1e-4, X.on1 + 1.1]] : [[X.uL - 1.1, X.on1 + 1.1]];
            for (const [ua, ub] of spans) quad(B, 'solid', at(s, ua, -0.9), at(s, ub, -0.9), at(s + STEP, ub, -0.9), at(s + STEP, ua, -0.9), PAL.bank);
          }
        },
      },
    };
    let THEME = THEMES.forest;

    // ---------------------------------------------------------------- the road, a stretch at a time
    /** Scenery is halved on Low graphics. */
    function dens() {
      return G.prefs.quality === 'low' ? 0.5 : 1;
    }
    /** One stretch of road with everything beside it. */
    function chunk(k) {
      G.warp = true;
      try {
        return buildChunkWarped(k);
      } finally {
        G.warp = false;
      }
    }
    function buildChunkWarped(k) {
      const s0 = k * CHUNK;
      const s1 = s0 + CHUNK;
      const o = at(s0, 0, 0);
      const B = builder(o[0], o[1], o[2]);
      const over = builder(o[0], o[1], o[2]); // what spans the road: hidden from the camera above it
      const rnd = mulberry((G.runSeed * 9973 + k * 7919) >>> 0);
      const group = new THREE.Group();
      group.position.set(o[0], o[1], o[2]);
      const overhead = new THREE.Group();
      const extra = (mesh, s, u, up, yawOff = 0, into = group) => {
        const p = at(s, u, up);
        mesh.position.set(p[0] - o[0], p[1] - o[1], p[2] - o[2]);
        mesh.rotation.y = yawAt(s) + yawOff;
        into.add(mesh);
      };
      const above = (mesh, s, u, up) => extra(mesh, s, u, up, 0, overhead);
      // Ground texture runs along s; restart it every kilometre (a whole number of tiles) so the
      // coordinates stay small.
      const tBase = Math.floor(s0 / 1000) * 1000;
      const tv = (x) => (x - tBase) / 4;
      // Road surfaces: ours, and the oncoming carriageway beyond the central reservation.
      for (let s = s0; s < s1 - 1e-6; s += STEP) {
        const sb = s + STEP;
        const va = s / ROAD_TEX;
        const vb = sb / ROAD_TEX;
        const f = G.forks.length ? forkAt(s) || forkAt(sb) : null;
        if (f && (forkO(f, s) > 0 || forkO(f, sb) > 0)) {
          // Through a fork our carriageway is two strips, one per branch.
          const e = 1e-4;
          const tB = (f.uB - X.uL) / (X.uR - X.uL);
          quad(B, 'road', at(s, X.uL, 0), at(s, f.uB - e, 0), at(sb, f.uB - e, 0), at(sb, X.uL, 0), K.white, [0, va], [tB, va], [tB, vb], [0, vb]);
          quad(B, 'road', at(s, f.uB + e, 0), at(s, X.uR, 0), at(sb, X.uR, 0), at(sb, f.uB + e, 0), K.white, [tB, va], [1, va], [1, vb], [tB, vb]);
        } else quad(B, 'road', at(s, X.uL, 0), at(s, X.uR, 0), at(sb, X.uR, 0), at(sb, X.uL, 0), K.white, [0, va], [1, va], [1, vb], [0, vb]);
        quad(B, 'road', at(s, X.on0, 0), at(s, X.on1, 0), at(sb, X.on1, 0), at(sb, X.on0, 0), K.white, [1, va], [0, va], [0, vb], [1, vb]);
        if (X.medianW > 1.5) {
          const mw = (X.on0 - X.uR - 0.6) / 4;
          quad(B, 'terrain', at(s, X.uR + 0.3, -0.12), at(s, X.on0 - 0.3, -0.12), at(sb, X.on0 - 0.3, -0.12), at(sb, X.uR + 0.3, -0.12), land(1, 5, s), [0, tv(s)], [mw, tv(s)], [mw, tv(sb)], [0, tv(sb)]);
        }
        else quad(B, 'solid', at(s, X.uR, 0), at(s, X.on0, 0), at(sb, X.on0, 0), at(sb, X.uR, 0), PAL.post);
      }
      // Ground on both sides.
      const D = THEME.D;
      for (const side of [-1, 1]) {
        for (let s = s0; s < s1 - 1e-6; s += STEP) {
          for (let i = 0; i < D.length - 1; i++) {
            const da = D[i];
            const db = D[i + 1];
            const ha = THEME.height(side, da, s);
            const hb = THEME.height(side, db, s);
            const col = THEME.color(side, (da + db) / 2, (ha + hb) / 2, Math.abs(hb - ha) / (db - da), s);
            quad(B, 'terrain', ground(side, da, s), ground(side, db, s), ground(side, db, s + STEP), ground(side, da, s + STEP), col, [da / 4, tv(s)], [db / 4, tv(s)], [db / 4, tv(s + STEP)], [da / 4, tv(s + STEP)]);
          }
        }
      }
      // Barriers.
      const city = G.map.theme === 'city';
      if (city) {
        concrete(B, s0, s1, X.uL - 0.3, 1.05);
        concrete(B, s0, s1, X.on1 + 0.3, 1.05);
      } else {
        guardrail(B, s0, s1, X.uL - 0.05, 1);
        guardrail(B, s0, s1, X.on1 + 0.05, -1);
      }
      if (G.map.median === 'concrete') concrete(B, s0, s1, X.uR + 0.3, 0.85);
      else {
        guardrail(B, s0, s1, X.uR + 0.05, -1);
        guardrail(B, s0, s1, X.on0 - 0.05, 1);
      }
      // Road studs every 18 m: white on the lane lines, red at the left edge, amber by the central
      // reservation. Tiny, but they flick past right beside the car.
      for (let s = Math.ceil((s0 - 6) / ROAD_TEX) * ROAD_TEX + 6; s < s1; s += ROAD_TEX) {
        if (s < s0) continue;
        const yaw = yawAt(s);
        const f = G.forks.length ? forkAt(s) : null;
        for (let i = 0; i <= X.lanes; i++) {
          const edge = i === 0 ? -0.1 : i === X.lanes ? 0.1 : 0;
          const u = X.uL + EDGE + i * X.laneW + edge;
          // At a fork's split line the studs follow both branches.
          for (const uu of f && i === f.k && forkO(f, s) > 0.05 ? [u - 0.01, u + 0.01] : [u]) {
            const p = at(s, uu, 0.025);
            addGeo(B, 'glow', T.box, p[0], p[1], p[2], 0.11, 0.05, 0.17, yaw, i === 0 ? STUD.red : i === X.lanes ? STUD.amber : STUD.white);
          }
        }
      }
      // Overpasses: driving under something is one of the strongest cues for speed.
      const kb0 = Math.max(0, Math.floor((s0 - 1500) / 2100) - 1);
      for (let kb = kb0; kb < kb0 + 3; kb++) {
        const sb = bridgeS(kb);
        if (sb >= s0 && sb < s1 && !inTunnel(sb, 60) && !inFork(sb, 60)) overpass(over, sb);
      }
      // Marker posts every 50 m (a cheap but strong cue for speed).
      if (!city) {
        for (let s = Math.ceil(s0 / 50) * 50; s < s1; s += 50) {
          if (inTunnel(s)) continue;
          const p = at(s, X.uL - 0.75, 0);
          addGeo(B, 'solid', T.box, p[0], p[1] + 0.6, p[2], 0.2, 1.2, 0.2, 0, K.white);
          addGeo(B, 'glow', T.box, p[0], p[1] + 1.0, p[2] + 0.1, 0.14, 0.2, 0.04, yawAt(s), C('#ff7a1a'));
        }
      }
      buildTunnels(B, over, s0, s1);
      THEME.decor(B, s0, s1, rnd, dens());
      // Overhead sign gantries every kilometre.
      for (let s = Math.ceil((s0 - 640) / 1000) * 1000 + 640; s < s1; s += 1000) {
        if (s < s0 || s < 600 || inTunnel(s, 30) || inFork(s, 40)) continue;
        const uA = X.uL - 0.7;
        const uB = X.uR + 0.4;
        for (const u of [uA, uB]) {
          const p = at(s, u, 0);
          box(over, 'solid', p[0], p[1] + 3.7, p[2], 0.5, 7.4, 0.5, PAL.gantry, yawAt(s));
        }
        const m = at(s, (uA + uB) / 2, 6.5);
        box(over, 'solid', m[0], m[1], m[2], uB - uA, 0.7, 0.6, PAL.gantry, yawAt(s));
        const back = at(s + 0.12, 0, 8.4);
        box(over, 'solid', back[0], back[1], back[2], 8.1, 4.3, 0.2, PAL.post, yawAt(s));
        above(new THREE.Mesh(PLANE.sign, MAT.signs[Math.floor(s / 1000) % MAT.signs.length]), s, 0, 8.4);
      }
      // Forks: warning signs, then the gap, island and cushion.
      for (const f of G.forks) {
        for (const ahead of [480, 240]) {
          const s = f.s0 - ahead;
          if (s < s0 || s >= s1) continue;
          for (const u of [X.uL - 1.4, X.uR + 0.3]) {
            const p = at(s, u, 0);
            addGeo(B, 'solid', T.box, p[0], p[1] + 1.2, p[2], 0.16, 2.4, 0.16, 0, PAL.post);
            extra(new THREE.Mesh(PLANE.works, MAT.forkSign), s, u, 3.4);
          }
        }
        if (f.s1 > s0 && f.s0 < s1) forkGeometry(B, f, Math.max(s0, f.s0), Math.min(s1, f.s1), rnd);
      }
      // Roadworks warning signs and billboards.
      for (const z of G.works) {
        for (const ahead of [500, 250]) {
          const s = z.s0 - ahead;
          if (s < s0 || s >= s1) continue;
          const u = z.side < 0 ? X.uL - 1.4 : X.uR + 0.3;
          const p = at(s, u, 0);
          addGeo(B, 'solid', T.box, p[0], p[1] + 1.2, p[2], 0.16, 2.4, 0.16, 0, PAL.post);
          extra(new THREE.Mesh(PLANE.works, MAT.worksSign), s, u, 3.4);
        }
      }
      if (city && rnd() < 0.3) {
        const side = rnd() < 0.5 ? -1 : 1;
        const s = s0 + rnd() * CHUNK;
        const u = side < 0 ? X.uL - 7 : X.on1 + 7;
        const p = at(s, u, -18);
        box(B, 'solid', p[0], p[1] + 13, p[2], 0.8, 26, 0.8, PAL.post);
        extra(new THREE.Mesh(PLANE.neon, MAT.neon[Math.floor(rnd() * MAT.neon.length)]), s, u, 11, -side * 0.45);
      }
      const geos = [...meshesFrom(B, group), ...meshesFrom(over, overhead)];
      group.add(overhead);
      scene.add(group);
      return { group, geos, overhead };
    }
    const STUD = { white: C('#ffffff'), red: C('#ff3a30'), amber: C('#ffb02a') };
    function overpass(B, s) {
      const yaw = yawAt(s);
      const city = G.map.theme === 'city';
      const face = PAL.concrete;
      const under = shade(PAL.concrete, 0.72);
      const uA = X.uL - 9;
      const uB = X.on1 + 9;
      const uM = (uA + uB) / 2;
      const deck = at(s, uM, 7.1);
      box(B, 'solid', deck[0], deck[1], deck[2], uB - uA, 1.1, 9, under, yaw);
      for (const e of [-4.45, 4.45]) {
        const q = at(s + e, uM, 8.1);
        box(B, 'solid', q[0], q[1], q[2], uB - uA, 0.95, 0.35, face, yaw);
      }
      const piers = [X.uL - 4, X.on1 + 4];
      if (X.on0 - X.uR > 2.5) piers.push((X.uR + X.on0) / 2);
      for (const u of piers) {
        const p = at(s, u, 0);
        box(B, 'solid', p[0], p[1] + 3.3, p[2], 1.3, 6.6, 2.4, face, yaw);
      }
      if (city) {
        for (const e of [-4.6, 4.6]) {
          const q = at(s + e, uM, 7.5);
          box(B, 'glow', q[0], q[1], q[2], uB - uA, 0.22, 0.08, PAL.neon[0], yaw);
        }
      } else {
        // Painted height-limit stripes on the leading edge.
        for (let u = X.uL - 0.5; u < X.on1; u += 1.6) {
          const q = at(s - 4.68, u, 7.0);
          box(B, 'solid', q[0], q[1], q[2], 0.8, 0.7, 0.1, PAL.kerb[0], yaw);
        }
      }
    }
    /** `u` is a sideways position, or a function of s for barriers that move (fork islands). */
    function guardrail(B, s0, s1, u, face) {
      const col = PAL.rail;
      const uf = typeof u === 'function' ? u : () => u;
      const step = Math.min(STEP, s1 - s0);
      for (let s = s0; s < s1 - 1e-6; s += step) {
        const sb = Math.min(s1, s + step);
        if (inTunnel(s + step / 2)) continue;
        quad(B, 'solid', at(s, uf(s), 0.48), at(sb, uf(sb), 0.48), at(sb, uf(sb), 0.84), at(s, uf(s), 0.84), col);
        quad(B, 'solid', at(s, uf(s), 0.63), at(sb, uf(sb), 0.63), at(sb, uf(sb), 0.69), at(s, uf(s), 0.69), shade(col, 0.55));
      }
      for (let s = Math.ceil(s0 / 4) * 4; s < s1; s += 4) {
        if (inTunnel(s)) continue;
        const p = at(s, uf(s) - face * 0.12, 0);
        addGeo(B, 'solid', T.box, p[0], p[1] + 0.42, p[2], 0.18, 0.9, 0.18, yawAt(s), PAL.post);
      }
    }
    function concrete(B, s0, s1, u, hgt) {
      const uf = typeof u === 'function' ? u : () => u;
      const step = Math.min(STEP, s1 - s0);
      for (let s = s0; s < s1 - 1e-6; s += step) {
        const sb = Math.min(s1, s + step);
        const ua = uf(s);
        const ub = uf(sb);
        // Every sixth section is painted.
        const side = Math.floor(s / STEP + 0.01) % 6 === 0 ? PAL.wall[1] : PAL.concrete;
        const col = mix(side, K.white, 0.25);
        quad(B, 'solid', at(s, ua - 0.3, 0), at(sb, ub - 0.3, 0), at(sb, ub - 0.11, hgt), at(s, ua - 0.11, hgt), side);
        quad(B, 'solid', at(s, ua + 0.3, 0), at(sb, ub + 0.3, 0), at(sb, ub + 0.11, hgt), at(s, ua + 0.11, hgt), side);
        quad(B, 'solid', at(s, ua - 0.11, hgt), at(sb, ub - 0.11, hgt), at(sb, ub + 0.11, hgt), at(s, ua + 0.11, hgt), col);
      }
    }

    // ---------------------------------------------------------------- fork scenery
    /**
     * Everything in a fork's gap between s = a and b: tarmac and hatching before the island,
     * shoulders, kerbs, barriers and scenery on it, and the crash cushion at its nose. Built in
     * true road positions (no warp).
     */
    function forkGeometry(B, f, a, b, rnd) {
      const was = G.warp;
      G.warp = false;
      const city = G.map.theme === 'city';
      const tu = 0.35 / (X.uR - X.uL); // a plain strip of asphalt in the road texture
      const line = PAL.line;
      const pts = [a];
      for (let s = Math.ceil(a / STEP) * STEP; s < b; s += STEP) if (s > a + 0.01) pts.push(s);
      for (const s of [f.sN, f.sT]) if (s > a + 0.01 && s < b - 0.01) pts.push(s);
      pts.push(b);
      pts.sort((x, y) => x - y);
      const oOf = (s) => forkO(f, s);
      for (let j = 0; j < pts.length - 1; j++) {
        const sa = pts[j];
        const sb = pts[j + 1];
        const oa = oOf(sa);
        const ob = oOf(sb);
        if (oa < 0.01 && ob < 0.01) continue;
        const va = sa / ROAD_TEX;
        const vb = sb / ROAD_TEX;
        const kerb = Math.floor(sa / 2.5) % 2 ? PAL.kerb[0] : PAL.kerb[1];
        const island = sa >= f.sN - 1e-6 && sb <= f.sT + 1e-6;
        const tar = (ua, ub, uc, ud) => quad(B, 'road', at(sa, ua, 0), at(sa, ub, 0), at(sb, uc, 0), at(sb, ud, 0), K.white, [tu, va], [tu, va], [tu, vb], [tu, vb]);
        if (!island) tar(f.uB - oa, f.uB + oa, f.uB + ob, f.uB - ob);
        else {
          tar(f.uB - oa, f.uB - oa + EDGE, f.uB - ob + EDGE, f.uB - ob);
          tar(f.uB + oa - EDGE, f.uB + oa, f.uB + ob, f.uB + ob - EDGE);
        }
        // Solid edge lines where the two carriageways part.
        if (oa > 0.12 || ob > 0.12) {
          quad(B, 'glow', at(sa, f.uB - oa, 0.012), at(sa, f.uB - oa + 0.15, 0.012), at(sb, f.uB - ob + 0.15, 0.012), at(sb, f.uB - ob, 0.012), line);
          quad(B, 'glow', at(sa, f.uB + oa - 0.15, 0.012), at(sa, f.uB + oa, 0.012), at(sb, f.uB + ob, 0.012), at(sb, f.uB + ob - 0.15, 0.012), line);
        }
        if (!island) continue;
        const iLa = f.uB - oa + EDGE;
        const iLb = f.uB - ob + EDGE;
        const iRa = f.uB + oa - EDGE;
        const iRb = f.uB + ob - EDGE;
        if (city) {
          // The decks part over a drop to the street.
          quad(B, 'solid', at(sa, iLa, 0), at(sb, iLb, 0), at(sb, iLb, -18), at(sa, iLa, -18), PAL.bank);
          quad(B, 'solid', at(sb, iRb, 0), at(sa, iRa, 0), at(sa, iRa, -18), at(sb, iRb, -18), PAL.bank);
          quad(B, 'terrain', at(sa, iLa, -18), at(sa, iRa, -18), at(sb, iRb, -18), at(sb, iLb, -18), PAL.land[0], [0, sa / 4], [(iRa - iLa) / 4, sa / 4], [(iRb - iLb) / 4, sb / 4], [0, sb / 4]);
        } else {
          quad(B, 'solid', at(sa, iLa, 0), at(sb, iLb, 0), at(sb, iLb, 0.15), at(sa, iLa, 0.15), kerb);
          quad(B, 'solid', at(sb, iRb, 0), at(sa, iRa, 0), at(sa, iRa, 0.15), at(sb, iRb, 0.15), kerb);
          const tb = Math.floor(sa / 1000) * 1000;
          quad(B, 'terrain', at(sa, iLa, 0.15), at(sa, iRa, 0.15), at(sb, iRb, 0.15), at(sb, iLb, 0.15), PAL.land[0], [0, (sa - tb) / 4], [(iRa - iLa) / 4, (sa - tb) / 4], [(iRb - iLb) / 4, (sb - tb) / 4], [0, (sb - tb) / 4]);
        }
      }
      // Hatching in the gap before the island and after it.
      for (let sc = Math.ceil(a / 9) * 9; sc < b; sc += 9) {
        const o = oOf(sc);
        if (o < 0.7 || (sc + 4.5 > f.sN - 3 && sc < f.sT)) continue;
        const o2 = oOf(sc + 4);
        for (const side of [-1, 1]) {
          const e0 = f.uB + side * (o - 0.25);
          const e1 = f.uB + side * Math.min(0.15, o2 - 0.25);
          const pa = at(sc, e0, 0.012);
          const pb = at(sc + 0.5, e0, 0.012);
          const pc = at(sc + 4.5, e1, 0.012);
          const pd = at(sc + 4, e1, 0.012);
          if (side < 0) quad(B, 'glow', pa, pd, pc, pb, line);
          else quad(B, 'glow', pa, pb, pc, pd, line);
        }
      }
      // Barriers along the island.
      const ia = Math.max(a, f.sN);
      const ib = Math.min(b, f.sT);
      if (ib > ia) {
        if (city) {
          concrete(B, ia, ib, (s) => f.uB - oOf(s) + EDGE + 0.3, 1.05);
          concrete(B, ia, ib, (s) => f.uB + oOf(s) - EDGE - 0.3, 1.05);
        } else {
          guardrail(B, ia, ib, (s) => f.uB - oOf(s) + EDGE + 0.05, -1);
          guardrail(B, ia, ib, (s) => f.uB + oOf(s) - EDGE - 0.05, 1);
        }
        forkDecor(B, f, ia, ib, rnd);
      }
      // The crash cushion: yellow and black, right where the island begins.
      if (f.sN - 3 >= a && f.sN - 3 < b) {
        for (let i = 0; i < 4; i++) {
          const sc = f.sN - 3 + i * 0.75 + 0.375;
          const p = at(sc, f.uB, 0.45);
          box(B, 'solid', p[0], p[1], p[2], 1.1, 0.9, 0.74, i % 2 ? K.black : K.hazard, yawAt(sc));
        }
        const p = at(f.sN - 3.05, f.uB, 0.6);
        box(B, 'glow', p[0], p[1], p[2], 1.1, 0.5, 0.04, K.hazard, yawAt(f.sN));
      }
      G.warp = was;
    }
    /** Trees, rocks, a stepped butte or a tower on a fork's island, by theme. */
    function forkDecor(B, f, a, b, rnd) {
      const theme = G.map.theme;
      const widthAt = (s) => 2 * forkO(f, s) - 2 * EDGE;
      // Big centrepieces where the island is wide: built in 20 m slices so they span chunks.
      for (let s = Math.ceil(a / 20) * 20; s < b; s += 20) {
        const w = widthAt(s + 10);
        const env = clamp(Math.min(s - f.sN - 40, f.sT - 40 - s) / 120, 0, 1);
        const hz = hash2(f.seed % 1000, Math.floor(s / 20));
        if (theme === 'desert' && w > 22 && env > 0) {
          const H = env * (18 + 26 * hash2(f.seed % 977, Math.floor(s / 60)));
          const p = at(s + 10, f.uB, 0);
          box(B, 'rock', p[0], p[1] + H / 2, p[2], w - 12, H, 20.5, K.white, yawAt(s + 10));
        } else if (theme === 'city' && w > 18 && env > 0 && hz < 0.6) {
          const H = 30 + 120 * hash2(f.seed % 911, Math.floor(s / 40));
          const p = at(s + 10, f.uB, -18);
          const fw = Math.min(w - 8, 26);
          box(B, 'solid', p[0], p[1] + H / 2, p[2], fw, H, 16, PAL.tower[Math.floor(hz * 8) % PAL.tower.length], yawAt(s + 10));
          for (let y = 6; y < H - 2; y += 7) {
            const q = at(s + 1.9, f.uB, -18 + y);
            box(B, 'glow', q[0], q[1], q[2], fw * 0.8, 1.2, 0.05, PAL.win[Math.floor(hash2(y, s) * 3)], yawAt(s + 10));
          }
        } else if (theme === 'alpine' && w > 16 && env > 0 && hz < 0.5) {
          const H = 10 + 25 * env * hash2(f.seed % 733, Math.floor(s / 20));
          const p = at(s + 10, f.uB + (hz - 0.25) * (w - 16), 0);
          const rad = Math.min(w - 8, 22) / 2;
          addGeo(B, 'solid', T.peak, p[0], p[1] + H / 2, p[2], rad, H, 9, hz * 6, PAL.rock);
          addGeo(B, 'solid', T.peak, p[0], p[1] + H * 0.8, p[2], rad * 0.4, H * 0.4, 3.6, hz * 6, K.white);
        }
      }
      // Smaller things scattered over the rest.
      const n = Math.min(14, Math.round(((b - a) * Math.max(0, widthAt((a + b) / 2))) / 260 * dens()));
      for (let i = 0; i < n; i++) {
        const s = a + rnd() * (b - a);
        const w = widthAt(s);
        if (w < 5) continue;
        const env = clamp(Math.min(s - f.sN - 40, f.sT - 40 - s) / 120, 0, 1);
        // Keep clear of the centrepiece.
        let u = f.uB + (rnd() - 0.5) * (w - 3);
        if ((theme === 'desert' && w > 22 && env > 0) || (theme === 'city' && w > 18)) {
          const half = theme === 'city' ? Math.min(w - 8, 26) / 2 + 1 : (w - 12) / 2 + 1;
          if (Math.abs(u - f.uB) < half) continue;
        }
        if (theme === 'city') continue;
        const p = at(s, u, 0.15);
        if (theme === 'forest') pine(B, p, 8 + rnd() * 9, pick(PAL.leaf, rnd));
        else if (theme === 'alpine') {
          if (rnd() < 0.6) pine(B, p, 6 + rnd() * 7, pick(PAL.leaf, rnd), true);
          else boulder(B, p, 1.5 + rnd() * 2, rnd);
        } else if (theme === 'desert') cactus(B, p, 3 + rnd() * 3, rnd);
        else bush(B, p, 1.2 + rnd(), pick(PAL.leafy, rnd), rnd);
      }
    }
    function buildTunnels(B, over, s0, s1) {
      for (const t of G.tunnels) {
        const a = Math.max(s0, t.s0);
        const b = Math.min(s1, t.s1);
        if (a >= b) continue;
        const uA = X.uL - 0.3;
        const uB = X.on1 + 0.3;
        const tile = PAL.concrete;
        const dark = mix(PAL.post, K.black, 0.35);
        for (let s = a; s < b - 1e-6; s = Math.min(b, s + STEP)) {
          const sn = Math.min(b, s + STEP);
          for (const [u, dir] of [
            [uA, 1],
            [uB, -1],
          ]) {
            quad(B, 'solid', at(s, u, 0), at(sn, u, 0), at(sn, u, 2.6), at(s, u, 2.6), Math.floor(s / STEP + 0.01) % 4 === 0 ? shade(tile, 0.8) : tile);
            quad(B, 'solid', at(s, u + dir * 0.03, 1.5), at(sn, u + dir * 0.03, 1.5), at(sn, u + dir * 0.03, 1.95), at(s, u + dir * 0.03, 1.95), PAL.kerb[0]);
            quad(B, 'solid', at(s, u, 2.6), at(sn, u, 2.6), at(sn, u, 5.6), at(s, u, 5.6), dark);
            quad(over, 'solid', at(s, u, 5.6), at(sn, u, 5.6), at(sn, u + dir * 1.6, 6.7), at(s, u + dir * 1.6, 6.7), dark);
          }
          quad(over, 'solid', at(s, uA + 1.6, 6.7), at(sn, uA + 1.6, 6.7), at(sn, uB - 1.6, 6.7), at(s, uB - 1.6, 6.7), shade(dark, 0.8));
          quad(over, 'solid', at(s, uA - 26, 15), at(sn, uA - 26, 15), at(sn, uB + 26, 15), at(s, uB + 26, 15), PAL.land[0]);
        }
        for (let s = Math.ceil(a / 7) * 7; s < b; s += 7) {
          for (const u of [uA + 0.9, uB - 0.9]) {
            const p = at(s, u, 6.05);
            box(over, 'glow', p[0], p[1], p[2], 0.7, 0.16, 2.4, C('#ffe08a'), yawAt(s));
          }
        }
        for (const s of [t.s0, t.s1]) {
          if (s < s0 || s >= s1) continue;
          const rock = PAL.rock;
          quad(B, 'solid', at(s, uA - 26, -2), at(s, uA, -2), at(s, uA, 15), at(s, uA - 26, 15), rock);
          quad(B, 'solid', at(s, uB, -2), at(s, uB + 26, -2), at(s, uB + 26, 15), at(s, uB, 15), rock);
          quad(over, 'solid', at(s, uA, 6.7), at(s, uB, 6.7), at(s, uB, 15), at(s, uA, 15), rock);
          // A striped portal: hard to miss, even in the fog.
          const n = Math.round((uB - uA + 1.6) / 1.6);
          const wd = (uB - uA + 1.6) / n;
          for (let i = 0; i < n; i++) {
            const u0 = uA - 0.8 + i * wd;
            quad(over, 'solid', at(s - 0.06, u0, 6.7), at(s - 0.06, u0 + wd, 6.7), at(s - 0.06, u0 + wd, 7.9), at(s - 0.06, u0, 7.9), i % 2 ? PAL.kerb[0] : PAL.kerb[1]);
          }
        }
      }
    }
    function dropChunk(c) {
      scene.remove(c.group);
      for (const g of c.geos) g.dispose();
    }

    // ---------------------------------------------------------------- environment per road
    let backdrop = null;
    let sea = null;
    /** Dress the scene for a road. game.js has already worked out its cross-section, X. */
    function setMap(m) {
      THEME = THEMES[m.theme];
      setPalette(m.theme);
      for (const d of mapDisposables) d.dispose();
      mapDisposables = [];
      const { LW } = X;
      const L = m.look;
      // The drawing style: sky, fog, light, ink and the colours of the menus.
      const art = G.artOf(m);
      ink.setLook(art, { fogNear: L.fogNear, fogFar: L.fogFar });
      applyTheme(root, art);
      const R = SCENES[m.theme].range;
      for (const mat of [MAT.rock, MAT.backdropRock]) {
        mat.uniforms.uA.value.set(R[0]);
        mat.uniforms.uB.value.set(R[1]);
        mat.uniforms.uC.value.set(R[2]);
      }
      if (SCENES[m.theme].win) for (const mat of [MAT.win, MAT.backdropWin]) SCENES[m.theme].win.forEach((c, i) => mat.uniforms[['uA', 'uB', 'uC'][i]].value.set(c));
      if (SCENES[m.theme].sea) {
        MAT.sea.uniforms.uA.value.set(SCENES.coast.sea[0]);
        MAT.sea.uniforms.uB.value.set(SCENES.coast.sea[1]);
      }
      MAT.floor.uniforms.uColor.value.set(SCENES[m.theme].land[0]);
      cockpit.radio(m.radio);
      setDial(m.maxKmh);
      // Road texture: flat tarmac, darker tyre tracks and the lane lines. The brush marks are added
      // by the material, so they never repeat.
      const S0 = SCENES[m.theme];
      const drawRoad = (g, w, hgt) => {
        const px = w / (LW + 2 * EDGE);
        g.fillStyle = S0.road;
        g.fillRect(0, 0, w, hgt);
        for (let i = 0; i < m.lanes; i++) {
          for (const off of [-0.85, 0.85]) {
            g.fillStyle = 'rgba(0,0,0,0.10)';
            g.fillRect((EDGE + (i + 0.5) * m.laneW + off - 0.32) * px, 0, 0.64 * px, hgt);
          }
        }
        // An expansion joint each repeat: a steady beat under the wheels.
        g.fillStyle = 'rgba(0,0,0,0.22)';
        g.fillRect(0, 0.6 * hgt, w, hgt * (0.22 / ROAD_TEX));
        g.fillStyle = S0.line;
        g.fillRect((EDGE - 0.24) * px, 0, 0.24 * px, hgt);
        g.fillStyle = S0.edge;
        g.fillRect((EDGE + LW) * px, 0, 0.24 * px, hgt);
        g.fillStyle = S0.line;
        for (let i = 1; i < m.lanes; i++) {
          const x = (EDGE + i * m.laneW - 0.1) * px;
          for (let k = 0; k < ROAD_TEX / DASH; k++) g.fillRect(x, ((k * DASH) / ROAD_TEX) * hgt, 0.2 * px, hgt * (3 / ROAD_TEX));
        }
      };
      // Wide custom roads get a wider texture, or their lane lines would be thinner than a pixel.
      const texW = Math.min(4096, Math.max(512, 2 ** Math.ceil(Math.log2(m.lanes * 110))));
      const roadTex = canvasTex(texW, 1024, drawRoad, { repeat: true, keepFn: keepMap });
      roadTex.wrapS = THREE.ClampToEdgeWrapping;
      roadTex.anisotropy = Math.min(16, maxAniso);
      MAT.road.uniforms.map.value = roadTex;
      MAT.road.uniforms.uA.value.set(LW + 2 * EDGE, ROAD_TEX, 1);
      MAT.road.uniforms.uB.value.set(LOOKS[art].night || L.night ? '#ffffff' : '#000000');
      // Gantry signs with made-up place names.
      m.signs.forEach((lines, k) => {
        const tex = canvasTex(
          512,
          256,
          (g, w, hgt) => {
            g.fillStyle = S0.sign;
            g.fillRect(0, 0, w, hgt);
            g.strokeStyle = '#fffaf0';
            g.lineWidth = 10;
            g.strokeRect(14, 14, w - 28, hgt - 28);
            g.fillStyle = '#fffaf0';
            g.font = `italic 900 50px ${FONT}`;
            g.textBaseline = 'middle';
            lines.forEach((line, i) => {
              const parts = line.match(/^(.*?)(\s+\d+)?$/);
              const y = hgt / 2 + (i - (lines.length - 1) / 2) * 62;
              g.textAlign = 'left';
              g.fillText(parts[1], 40, y);
              if (parts[2]) {
                g.textAlign = 'right';
                g.fillText(parts[2].trim(), w - 40, y);
              }
            });
          },
          { keepFn: keepMap },
        );
        MAT.signs[k].uniforms.map.value = tex;
      });
      buildBackdrop(m);
    }

    function buildBackdrop(m) {
      if (backdrop) {
        scene.remove(backdrop);
        backdrop = null;
      }
      if (sea) scene.remove(sea);
      sea = null;
      const rnd = mulberry(m.level * 1013);
      const B = builder();
      const R = PAL.range;
      backdrop = new THREE.Group();
      const ring = (n, r0, r1, fn) => {
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + rnd() * 0.1;
          const r = r0 + rnd() * (r1 - r0);
          fn(Math.cos(a) * r, Math.sin(a) * r, (r - r0) / (r1 - r0 || 1));
        }
      };
      const plane = (mat, follow) => {
        sea = new THREE.Mesh(keepMap(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2)), mat);
        if (follow != null) sea.userData.follow = follow;
        else sea.position.y = SEA_Y;
        scene.add(sea);
      };
      if (m.theme === 'forest') {
        // Rounded, overlapping hills in three greens.
        ring(44, 1400, 2200, (x, z, f) => {
          const H = 130 + rnd() * 260 + f * 160;
          const W = 260 + rnd() * 300;
          addGeo(B, 'solid', T.blob, x, -60, z, W, H, W, rnd() * 3, R[Math.min(2, Math.floor(f * 3))]);
        });
      } else if (m.theme === 'coast') {
        ring(18, 1700, 2300, (x, z, f) => {
          if (x > -200) return; // headlands only out over the sea, on the left
          addGeo(B, 'solid', T.blob, x, -40, z, 380 + rnd() * 300, 90 + rnd() * 120, 300, rnd() * 3, R[f > 0.5 ? 1 : 0]);
        });
        // A lighthouse on a far headland, and a few boats.
        const lx = -900;
        const lz = -1400;
        addGeo(B, 'solid', T.blob, lx, -10, lz, 220, 70, 160, 0, R[0]);
        for (let i = 0; i < 6; i++) addGeo(B, 'solid', T.pole, lx, 50 + i * 12, lz, 12 - i * 0.9, 12, 12 - i * 0.9, 0, i % 2 ? K.white : C('#ff3b4e'));
        addGeo(B, 'glow', T.pole, lx, 124, lz, 7, 10, 7, 0, C('#ffe66a'));
        for (let i = 0; i < 9; i++) {
          const bx = -260 - rnd() * 800;
          const bz = -200 - rnd() * 1600;
          addGeo(B, 'solid', T.box, bx, SEA_Y + 1.6, bz, 4, 2.6, 12, 0.3, C('#ff3b4e'));
          addGeo(B, 'solid', T.peak, bx, SEA_Y + 11, bz, 5, 17, 0.4, 0, K.white);
        }
        plane(MAT.sea);
      } else if (m.theme === 'desert') {
        ring(30, 1300, 2200, (x, z, f) => {
          const w = 70 + rnd() * 190;
          const H = 110 + rnd() * 190 + f * 80;
          const yaw = rnd() * 3;
          addGeo(B, 'rock', T.mesa, x, H / 2 - 60, z, w, H + 60, w * 0.8, yaw, K.white);
          addGeo(B, 'rock', T.mesa, x, -10, z, w * 1.6, 90, w * 1.4, yaw, K.white);
        });
        plane(MAT.floor, -2.5);
      } else if (m.theme === 'alpine') {
        ring(36, 1400, 2300, (x, z, f) => {
          const H = 430 + rnd() * 460;
          const W = 330 + rnd() * 300;
          const yaw = rnd() * 3;
          addGeo(B, 'solid', T.peak, x, H / 2 - 80, z, W, H, W, yaw, R[f > 0.5 ? 1 : 0]);
          addGeo(B, 'solid', T.peak, x, H - 78 - H * 0.21, z, W * 0.44, H * 0.43, W * 0.44, yaw, R[2]);
        });
      } else if (m.theme === 'city') {
        const W2 = builder();
        ring(110, 1200, 1900, (x, z, f) => {
          const w = 50 + rnd() * 90;
          const H = 60 + Math.pow(rnd(), 1.6) * 360;
          const t = shade(pick(PAL.tower, rnd), 1 - f * 0.25);
          const pts = [
            [x - w / 2, z - w / 2],
            [x + w / 2, z - w / 2],
            [x + w / 2, z + w / 2],
            [x - w / 2, z + w / 2],
          ];
          for (let i = 0; i < 4; i++) {
            const a = pts[i];
            const b = pts[(i + 1) % 4];
            quad(W2, 'win', [a[0], -90, a[1]], [b[0], -90, b[1]], [b[0], H, b[1]], [a[0], H, a[1]], t, [0, 0], [w / 400, 0], [w / 400, (H + 90) / 400], [0, (H + 90) / 400]);
          }
          if (H > 220) box(B, 'glow', x, H + 4, z, w * 0.5, 7, w * 0.5, pick(PAL.neon, rnd));
        });
        backdrop.add(new THREE.Mesh(keepMap(geoFrom(W2.win)), MAT.backdropWin));
        plane(MAT.floor, -18.6);
      }
      if (B.solid.p.length) backdrop.add(new THREE.Mesh(keepMap(geoFrom(B.solid)), MAT.backdrop));
      if (B.rock.p.length) backdrop.add(new THREE.Mesh(keepMap(geoFrom(B.rock)), MAT.backdropRock));
      if (B.glow.p.length) backdrop.add(new THREE.Mesh(keepMap(geoFrom(B.glow)), MAT.backdropGlow));
      scene.add(backdrop);
    }

    // ================================================================ effects
    const particles = (() => {
      const smoke = ink.puffs(70, '#d9d3dc');
      const sparks = ink.sparks(160, '#ffd23a');
      scene.add(smoke.mesh, sparks.mesh);
      return {
        smoke,
        sparks,
        update(dt) {
          const v = G.run ? G.run.speed : 0;
          smoke.update(dt);
          sparks.update(dt, [0, 0, -v]);
        },
        clear() {
          smoke.clear();
          sparks.clear();
        },
      };
    })();
    function sparkBurst(p, n, side) {
      const r = G.run;
      const dx = rdx(r.s);
      const nn = Math.sqrt(1 + dx * dx);
      for (let i = 0; i < n; i++) {
        const sp = r.speed * (0.55 + Math.random() * 0.35);
        const lat = (side || (Math.random() - 0.5) * 2) * (1 + Math.random() * 3);
        particles.sparks.emit(p[0], p[1], p[2], (dx / nn) * sp + lat / nn + (Math.random() - 0.5) * 2, 1 + Math.random() * 4, (-1 / nn) * sp + (lat * dx) / nn + (Math.random() - 0.5) * 2, 0.25 + Math.random() * 0.35);
      }
    }
    const rand = () => Math.random() - 0.5;
    /** The cloud when you hit something square. */
    function crashSmoke(p) {
      for (let i = 0; i < 26; i++) particles.smoke.emit(p[0] + rand() * 2, p[1], p[2] + rand() * 2, rand() * 9, 1 + Math.random() * 4, rand() * 9 - G.run.speed * 0.2, 1.2 + Math.random(), 0.8 + Math.random() * 1.1);
    }
    /** What trails off the car while it spins to a stop. */
    function wreckSmoke(p) {
      particles.smoke.emit(p[0], p[1], p[2], rand() * 3, 1.5 + Math.random() * 2, rand() * 3, 1.3, 0.6 + Math.random() * 0.6);
    }

    // ================================================================ each frame
    /** Lean, dive and wheels. game.js has already put the car on the road. */
    function poseCar(dt) {
      const r = G.run;
      const c = r.crash;
      player.body.rotation.z = c ? c.roll : -r.steer * GRIP * 0.003;
      player.body.rotation.x = !c && r.brake ? -0.022 : 0;
      for (const w of player.wheels) {
        w.spin.rotation.x = (w.spin.rotation.x - (r.speed * dt) / w.r) % (Math.PI * 2);
        if (w.front) w.hub.rotation.y = -r.steer * 0.35;
      }
    }
    /** The car's interior: `rush` is how fast it feels, 0 to 1. */
    function dash(view, kmh, rush, dt) {
      const r = G.run;
      cockpit.el.hidden = view !== 'cockpit';
      if (view !== 'cockpit') return;
      // A pretend five-speed box, so the rev counter has something to do.
      const g = clamp(kmh / (G.map.maxKmh * 1.02), 0, 0.999) * 5;
      cockpit.set({ speed: kmh, frac: kmh / dialMax, rpm: 0.3 + 0.62 * (g % 1), steer: r.steer, lat: r.steer * rush + r.steer * 0.3, buzz: G.calm ? 0 : rush * 0.6 + r.shake, dark: G.tunnelFade, dt });
    }
    const drawMirror = G.mirror({ renderer, scene, player, keep, before: (cam) => ink.sky.position.copy(cam.position) });
    /** Draw the frame. `v` is the speed to show, in m/s: 0 when the car is not being driven. */
    function draw(dt, view, v) {
      const r = G.run;
      // Things that follow the camera.
      if (backdrop) backdrop.position.set(camera.position.x, 0, camera.position.z);
      if (sea) sea.position.set(camera.position.x, sea.userData.follow != null ? G.floorY(r.s, sea.userData.follow) : SEA_Y, camera.position.z);
      // From high above, the haze starts at the ground rather than at the camera.
      ink.U.uFog.value.set(G.map.look.fogNear + G.fogLift, G.map.look.fogFar + G.fogLift);
      // Tunnels dim the daylight; night roads and tunnels switch the headlights on.
      ink.U.uDark.value = G.tunnelFade * 0.75;
      ink.U.uHead.value = G.map.look.night ? 0.9 : G.tunnelFade;
      const hp = at(r.s + 1.5, r.u, 0.8);
      const ht = at(r.s + 40, r.u, 0);
      ink.U.uHeadPos.value.set(hp[0], hp[1], hp[2]);
      ink.U.uHeadDir.value.set(ht[0] - hp[0], ht[1] - hp[1], ht[2] - hp[2]).normalize();
      particles.update(dt);
      // Blur and speed lines build with speed, and jump for a moment on a near miss.
      const rush = clamp((v * 3.6 - 70) / 250, 0, 1);
      ink.render(scene, camera, {
        speed: rush,
        blur: G.calm ? 0 : (view === 'cockpit' ? 0.17 : 0.21) * Math.pow(rush, 1.2) + r.fovKick * 0.05,
        lines: rush > 0 ? clamp(rush * 0.95 - 0.12 + r.fovKick * 0.35, 0, 1) * (G.calm ? 0.3 : 1) : 0,
      });
      if (G.adapt && G.state === 'running' && ink.pacing()) G.applyQuality();
      const live = view === 'cockpit' && G.prefs.quality !== 'low';
      cockpit.live(live);
      G.mirrorEl.hidden = view !== 'cockpit';
      if (live) drawMirror(cockpit.mirror);
    }
    function setQuality(low) {
      ink.setLow(low);
      renderer.setPixelRatio(low ? 0.6 : Math.min(window.devicePixelRatio || 1, 1.5) * ink.scale);
    }

    return {
      id: 'comic',
      canvas,
      interior: cockpit.el,
      camera,
      // Where this look differs from the cameras in game.js (CAM_BASE), in the units of the camera menu.
      // `pull` is how far speed draws the chase camera in and down.
      cam: {
        cockpit: { fov: 76, widen: 24, side: 0.12 },
        roof: { fov: 80, widen: 26 },
        bumper: { fov: 80, widen: 26 },
        chase: { fov: 72, widen: 28, back: 5.7, height: 2.0, aim: 1.0, lean: 0.035 / DEG, pull: [1.1, 0.2] },
      },
      vignette: [260, 0.55], // km/h over 150 at which the edges are darkest, and how dark
      paints: { car: CAR_PAINT.length, cab: CAB_PAINT.length, box: BOX_PAINT.length },
      player,
      coneMesh,
      vehicle,
      remove: (mesh) => scene.remove(mesh.group),
      setMap,
      chunk,
      dropChunk,
      sparkBurst,
      crashSmoke,
      wreckSmoke,
      clearEffects: () => particles.clear(),
      poseCar,
      dash,
      draw,
      setQuality,
      resize(W, H) {
        renderer.setSize(W, H, false);
        cockpit.layout(W, H);
      },
      /** Where the mirror glass is, and the gap to leave under it for the warnings. */
      get mirror() {
        return cockpit.mirror;
      },
      mirrorGap: 26,
      /** How far under the road the flat floor lies, if this road has one. */
      get floor() {
        return sea && sea.userData.follow != null ? sea.userData.follow : null;
      },
      // The road cards on the start screen: a thumbnail in the road's own style, and two colours.
      swatch: (m) => WG.toonScenery.swatch(m.theme, G.artOf(m)),
      ui: (m) => m.ui,
      dispose() {
        for (const d of mapDisposables) d.dispose();
        for (const d of disposables) d.dispose && d.dispose();
        ink.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
        // Take the menu colours off again.
        delete root.dataset.look;
        for (const name of [...root.style]) if (/^--(ink|ck)-/.test(name)) root.style.removeProperty(name);
      },
      // For the tests.
      get look() {
        return ink.lookId;
      },
      get scale() {
        return ink.scale;
      },
      dialLabels: () => [...cockpit.el.querySelectorAll('.labels text')].map((l) => l.textContent),
    };
  };
})();
