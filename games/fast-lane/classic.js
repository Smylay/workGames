// Fast Lane's classic look: the flat-shaded low-poly picture the game had before the comic-book
// overhaul. Picked with Look on the start screen.
//
// Like comic.js this file only draws, and it returns the same parts: see the note at the top of
// that file. It is kept as it was, so changes to the comic look do not need repeating here; new
// things on the road do.
(function () {
  'use strict';
  const WG = window.WorkGames;
  const looks = WG.fastLaneLooks || (WG.fastLaneLooks = {});

  looks.classic = function (G) {
    // The road, the rules' numbers and small helpers. Anything that changes during a run is read
    // from G when it is needed: G.map, G.run, G.state, G.prefs, G.forks, G.tunnels, G.works.
    const { THREE, h, CHUNK, STEP, DASH, ROAD_TEX, EDGE, SEA_Y, GRIP, MAX_CONES, VEH, X, clamp, lerp, mulberry, hash2, noise2 } = G;
    const { at, yawAt, rdx, ry, bridgeS, forkAt, forkO, inFork, inTunnel } = G;

    // Sky, light and tarmac for each theme, and the two colours of its road card.
    const LOOK = {
      forest: {
        ui: ['#3f7fd0', '#4c7a33'],
        skyTop: 0x3f7fd0, skyMid: 0x8dbfe8, horizon: 0xd6e6ea, below: 0x7d9a74, fog: 0xcadcdf,
        hemiSky: 0xe8f3ff, hemiGround: 0x51703c, hemi: 0.85, sun: 0xfff2d8, sunI: 0.85, sunDir: [-0.45, 0.75, -0.35],
        asphalt: '#4a4d52', sprite: { color: '255,247,224', size: 260 },
      },
      coast: {
        ui: ['#2f7fd6', '#e7e4da'],
        skyTop: 0x2f7fd6, skyMid: 0x83c3f0, horizon: 0xe4f0f4, below: 0x5f93ad, fog: 0xd5e7ee,
        hemiSky: 0xf0f8ff, hemiGround: 0x6f8a5a, hemi: 0.9, sun: 0xfff5e0, sunI: 0.8, sunDir: [0.55, 0.45, -0.6],
        asphalt: '#53565c', sprite: { color: '255,251,232', size: 240 },
      },
      desert: {
        ui: ['#d9805a', '#3b3f8f'],
        skyTop: 0x3a3d8c, skyMid: 0xd9805a, horizon: 0xffc58a, below: 0xc98a58, fog: 0xf0b487,
        hemiSky: 0xffd9b0, hemiGround: 0x8a4a2a, hemi: 0.85, sun: 0xffb070, sunI: 0.95, sunDir: [0.08, 0.1, -1],
        asphalt: '#55504c', sprite: { color: '255,179,92', size: 620 },
      },
      alpine: {
        ui: ['#b8c4cf', '#4a5560'],
        skyTop: 0x8a98a8, skyMid: 0xb8c4cf, horizon: 0xdfe6ec, below: 0xd5dce2, fog: 0xdde4ea,
        hemiSky: 0xf4f8ff, hemiGround: 0x9aa4ad, hemi: 1.0, sun: 0xffffff, sunI: 0.35, sunDir: [0.2, 1, 0.1],
        asphalt: '#3d4045', sprite: null,
      },
      city: {
        ui: ['#ff3fa4', '#1c1240'],
        skyTop: 0x05040f, skyMid: 0x1a1238, horizon: 0x4a2a5e, below: 0x120f1c, fog: 0x2a1d40,
        hemiSky: 0x6a70b0, hemiGround: 0x1a1426, hemi: 0.6, sun: 0x9fb4ff, sunI: 0.3, sunDir: [-0.3, 0.8, -0.5],
        asphalt: '#34363e', sprite: { color: '232,236,255', size: 90, dir: [-0.35, 0.3, -0.88] },
      },
    };

    // ================================================================ interior
    const cockpit = h('div', { class: 'fl-cockpit', 'aria-hidden': 'true' });
    cockpit.innerHTML = cockpitSvg();
    const wheelEl = cockpit.querySelector('.fl-wheel');
    const needleEl = cockpit.querySelector('.fl-needle');
    const dialLabels = cockpit.querySelector('.fl-dial-labels');
    let dialMax = 400;
    /** The dial reads to 400 km/h, or further on a faster custom road. */
    function setDial(maxKmh) {
      const top = maxKmh <= 380 ? 400 : Math.ceil((maxKmh * 1.05) / 200) * 200;
      if (top === dialMax) return;
      dialMax = top;
      let labels = '';
      for (let k = 0; k <= 40; k += 10) {
        const a = ((-120 + (240 * k) / 40) * Math.PI) / 180;
        labels += `<text x="${(Math.sin(a) * 44).toFixed(1)}" y="${(-Math.cos(a) * 44 + 5).toFixed(1)}">${Math.round((top * k) / 40)}</text>`;
      }
      dialLabels.innerHTML = labels;
    }
    const digEl = cockpit.querySelector('.fl-dig');
    const radioEl = cockpit.querySelector('.fl-radio');
    function cockpitSvg() {
      // Right-hand drive: the camera sits in the right seat, so the near A-pillar is the thick one.
      let ticks = '';
      let labels = '';
      for (let k = 0; k <= 40; k++) {
        const a = ((-120 + (240 * k) / 40) * Math.PI) / 180;
        const r0 = k % 5 === 0 ? 58 : 66;
        ticks += `M${(Math.sin(a) * r0).toFixed(1)} ${(-Math.cos(a) * r0).toFixed(1)}L${(Math.sin(a) * 72).toFixed(1)} ${(-Math.cos(a) * 72).toFixed(1)}`;
        if (k % 10 === 0) labels += `<text x="${(Math.sin(a) * 44).toFixed(1)}" y="${(-Math.cos(a) * 44 + 5).toFixed(1)}">${k * 10}</text>`;
      }
      return `
      <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice">
        <defs>
          <linearGradient id="flDash" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c2f36"/><stop offset=".3" stop-color="#1b1d22"/><stop offset="1" stop-color="#0b0c0f"/></linearGradient>
          <linearGradient id="flPilL" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0c0d10"/><stop offset="1" stop-color="#24272d"/></linearGradient>
          <linearGradient id="flPilR" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#0c0d10"/><stop offset="1" stop-color="#26292f"/></linearGradient>
          <radialGradient id="flDial" cx="50%" cy="40%" r="65%"><stop offset="0" stop-color="#16232d"/><stop offset="1" stop-color="#04070a"/></radialGradient>
          <linearGradient id="flSleeve" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a4a63"/><stop offset="1" stop-color="#1d2533"/></linearGradient>
        </defs>
        <path d="M0 0H1600V40Q800 64 0 40Z" fill="#131417"/>
        <path d="M790 40h20v26h-20z" fill="#0d0e10"/>
        <path d="M0 40L92 44L352 606L246 636L0 636Z" fill="url(#flPilL)"/>
        <path d="M1600 40L1452 46L1342 602L1462 648L1600 648Z" fill="url(#flPilR)"/>
        <path d="M0 626C300 598 520 586 800 588C1080 590 1300 602 1600 640V900H0Z" fill="url(#flDash)"/>
        <path d="M0 626C300 598 520 586 800 588C1080 590 1300 602 1600 640" fill="none" stroke="#3b3f47" stroke-width="3"/>
        <path d="M640 640Q800 606 960 640L948 690Q800 664 652 690Z" fill="#0a0b0e"/>
        <g fill="#0d0e11" stroke="#25282e" stroke-width="2">
          <rect x="190" y="652" width="130" height="38" rx="9"/>
          <rect x="1290" y="664" width="110" height="36" rx="9"/>
        </g>
        <g stroke="#1d2025" stroke-width="3"><path d="M200 664H310M200 676H310M1300 676H1390M1300 688H1390"/></g>
        <rect x="222" y="746" width="210" height="58" rx="7" fill="#07090b" stroke="#2c3036" stroke-width="2"/>
        <text class="fl-radio" x="327" y="783" text-anchor="middle">FM</text>
        <g transform="translate(800 742)">
          <circle r="80" fill="url(#flDial)" stroke="#2f343c" stroke-width="5"/>
          <path d="${ticks}" stroke="#cfe8f2" stroke-width="2.5"/>
          <g class="fl-dial-labels" text-anchor="middle">${labels}</g>
          <g class="fl-needle"><path d="M-3.5 10L0 -70L3.5 10Z" fill="#ff5a36"/></g>
          <circle r="8" fill="#1c2026"/>
          <text class="fl-dig" y="48" text-anchor="middle">0</text>
          <text class="fl-dig-u" y="63" text-anchor="middle">km/h</text>
        </g>
        <g class="fl-wheel">
          <path d="M392 920L470 812L560 830L520 920Z" fill="url(#flSleeve)"/>
          <path d="M1208 920L1130 812L1040 830L1080 920Z" fill="url(#flSleeve)"/>
          <circle cx="800" cy="950" r="340" fill="none" stroke="#101114" stroke-width="42"/>
          <circle cx="800" cy="950" r="356" fill="none" stroke="#24272c" stroke-width="3"/>
          <circle cx="800" cy="950" r="95" fill="#121316" stroke="#24272c" stroke-width="3"/>
          <path d="M786 612h28v18h-28z" fill="#ff7b1c"/>
          <g fill="#1b1a19" stroke="#34312e" stroke-width="3">
            <ellipse cx="512" cy="786" rx="50" ry="36" transform="rotate(-30 512 786)"/>
            <ellipse cx="1088" cy="786" rx="50" ry="36" transform="rotate(30 1088 786)"/>
          </g>
          <g stroke="#3a3632" stroke-width="3" fill="none">
            <path d="M488 760q16 -10 34 -4M498 776q16 -10 34 -4M508 792q14 -8 30 -4"/>
            <path d="M1112 760q-16 -10 -34 -4M1102 776q-16 -10 -34 -4M1092 792q-14 -8 -30 -4"/>
          </g>
        </g>
      </svg>`;
    }

    // ================================================================ renderer
    const { canvas, renderer } = G.newRenderer({ antialias: true });
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const disposables = [];
    const keep = (x) => (disposables.push(x), x);
    let mapDisposables = [];
    const keepMap = (x) => (mapDisposables.push(x), x);

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xffffff, 100, 600);
    const camera = new THREE.PerspectiveCamera(66, 1, 0.1, 3200);
    scene.add(camera);
    const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 1);
    scene.add(sun, sun.target);
    const headlight = new THREE.SpotLight(0xfff1d0, 0, 150, 0.45, 0.6, 1);
    scene.add(headlight, headlight.target);
    // ---------------------------------------------------------------- colours & textures
    // Colours and the mesh builder are shared with the comic look; the shapes made from them are not.
    const shapes = keep(WG.toonScenery(THREE));
    const { C, mix, shade, T, builder, quad, addGeo, box, geoFrom } = shapes;
    const cssHex = (hex) => '#' + hex.toString(16).padStart(6, '0');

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
    // Fine grit for the ground either side, multiplied with each strip's colour. Without it the
    // verges are flat colour and give the eye nothing to track, which makes speed feel slow.
    const groundTex = canvasTex(
      256,
      256,
      (g, w, hgt) => {
        g.fillStyle = '#f2f2f2';
        g.fillRect(0, 0, w, hgt);
        for (let i = 0; i < 16; i++) {
          const x = Math.random() * w;
          const y = Math.random() * hgt;
          const rad = 18 + Math.random() * 40;
          const grad = g.createRadialGradient(x, y, 0, x, y, rad);
          grad.addColorStop(0, 'rgba(0,0,0,0.09)');
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = grad;
          g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
        }
        for (let i = 0; i < 1400; i++) {
          const v = Math.floor(140 + Math.random() * 90);
          g.fillStyle = `rgb(${v},${v},${v})`;
          g.fillRect(Math.random() * w, Math.random() * hgt, 1 + Math.random() * 2.5, 2 + Math.random() * 5);
        }
        g.fillStyle = 'rgba(255,255,255,0.6)';
        for (let i = 0; i < 400; i++) g.fillRect(Math.random() * w, Math.random() * hgt, 1 + Math.random() * 1.5, 1 + Math.random() * 2);
      },
      { repeat: true },
    );
    groundTex.anisotropy = Math.min(16, maxAniso);
    const softTex = canvasTex(64, 64, (g, s) => {
      const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.4, 'rgba(255,255,255,0.55)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
    });
    const poolTex = canvasTex(128, 128, (g, s) => {
      const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      grad.addColorStop(0, 'rgba(255,255,255,0.9)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0.35)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
    });
    const winTex = canvasTex(
      256,
      256,
      (g, s) => {
        g.fillStyle = '#0c0d12';
        g.fillRect(0, 0, s, s);
        const cell = s / 8;
        for (let y = 0; y < 8; y++) {
          for (let x = 0; x < 8; x++) {
            const r = Math.random();
            g.fillStyle = r < 0.34 ? '#ffd596' : r < 0.46 ? '#bcdcff' : r < 0.52 ? '#ff9fd8' : '#1b1e28';
            g.fillRect(x * cell + 5, y * cell + 6, cell - 10, cell - 11);
          }
        }
      },
      { repeat: true },
    );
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
      g.fillStyle = '#c8102e';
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
      g.font = 'bold 64px Arial, sans-serif';
      g.textAlign = 'center';
      g.fillText('!', s / 2, 126);
      g.font = 'bold 30px Arial, sans-serif';
      g.fillText('LANE', s / 2, 196);
      g.fillText('CLOSED', s / 2, 232);
    });
    const NEON_SIGNS = [
      ['VOLTA', '#ff3fa4'],
      ['NOODLES 24H', '#39e6ff'],
      ['HOTEL ORBIT', '#ffd23f'],
      ['ZIPP', '#7cff6b'],
      ['MEGABYTE', '#b77bff'],
      ['ARCADE', '#ff6a3d'],
    ];
    const neonTex = NEON_SIGNS.map(([text, color]) =>
      canvasTex(512, 256, (g, w, hgt) => {
        g.fillStyle = '#07060c';
        g.fillRect(0, 0, w, hgt);
        g.strokeStyle = color;
        g.lineWidth = 6;
        g.shadowColor = color;
        g.shadowBlur = 18;
        g.strokeRect(14, 14, w - 28, hgt - 28);
        g.font = `bold ${text.length > 8 ? 62 : 92}px Arial, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = '#ffffff';
        g.shadowBlur = 26;
        g.fillText(text, w / 2, hgt / 2);
        g.fillText(text, w / 2, hgt / 2);
      }),
    );

    // ---------------------------------------------------------------- materials
    const MAT = {
      solid: keep(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })),
      terrain: keep(new THREE.MeshLambertMaterial({ vertexColors: true, map: groundTex, side: THREE.DoubleSide })),
      glow: keep(new THREE.MeshBasicMaterial({ vertexColors: true })),
      road: keep(new THREE.MeshLambertMaterial({ color: 0xffffff })),
      win: keep(new THREE.MeshBasicMaterial({ map: winTex, vertexColors: true })),
      pool: keep(new THREE.MeshBasicMaterial({ map: poolTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })),
      backdrop: keep(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })),
      backdropWin: keep(new THREE.MeshBasicMaterial({ map: winTex, vertexColors: true, fog: false })),
      indicator: keep(new THREE.MeshBasicMaterial({ color: 0xffa31a })),
      shadow: keep(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false })),
      cone: keep(new THREE.MeshLambertMaterial({ vertexColors: true })),
      worksSign: keep(new THREE.MeshBasicMaterial({ map: worksSignTex })),
      forkSign: keep(new THREE.MeshBasicMaterial({ map: forkSignTex })),
      arrows: arrowTex.map((map) => keep(new THREE.MeshBasicMaterial({ map }))),
      neon: neonTex.map((map) => keep(new THREE.MeshBasicMaterial({ map }))),
      signs: [],
    };
    const PLANE = {
      sign: keep(new THREE.PlaneGeometry(7.6, 3.8)),
      neon: keep(new THREE.PlaneGeometry(11, 5.5)),
      works: keep(new THREE.PlaneGeometry(2.4, 2.4)),
      arrow: keep(new THREE.PlaneGeometry(1.7, 1.7)),
      indicator: keep(new THREE.BoxGeometry(0.22, 0.12, 0.05)),
      shadow: keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)),
    };
    function meshesFrom(B, group, mats = MAT) {
      const geos = [];
      for (const key of ['solid', 'terrain', 'glow', 'road', 'win', 'pool']) {
        if (!B[key].p.length) continue;
        const geo = geoFrom(B[key]);
        geos.push(geo);
        group.add(new THREE.Mesh(geo, mats[key]));
      }
      return geos;
    }

    // ---------------------------------------------------------------- vehicle models
    // Built facing -z, origin at the middle of the footprint on the ground.
    const K = {
      glass: C(0x26333f),
      tyre: C(0x16171a),
      hub: C(0x9aa0a6),
      trim: C(0x25272c),
      plateR: C(0xf2c41c),
      plateF: C(0xeeeeea),
      tail: C(0xff2a2a),
      head: C(0xfff3d6),
      black: C(0x111214),
      chassis: C(0x202226),
      amber: C(0xffa31a),
      cream: C(0xece6d4),
      chrome: C(0xc8ccd2),
      white: C(0xf1f1ee),
      orange: C(0xf28c28),
    };
    function wheel(B, x, z, r, w) {
      addGeo(B, 'solid', T.wheel, x, r, z, w, r, r, 0, K.tyre);
      addGeo(B, 'solid', T.wheel, x, r, z, w + 0.02, r * 0.5, r * 0.5, 0, K.hub);
    }
    function lamps(B, W, L, yTail, yHead, tw = 0.36) {
      for (const x of [-1, 1]) {
        box(B, 'glow', x * (W / 2 - 0.28), yTail, L / 2 + 0.01, tw, 0.14, 0.03, K.tail);
        box(B, 'glow', x * (W / 2 - 0.28), yHead, -L / 2 - 0.01, 0.34, 0.13, 0.03, K.head);
      }
    }
    function plates(B, L, yR, yF) {
      box(B, 'solid', 0, yR, L / 2 + 0.005, 0.52, 0.12, 0.03, K.plateR);
      box(B, 'solid', 0, yF, -L / 2 - 0.005, 0.52, 0.12, 0.03, K.plateF);
    }
    function mCar(B, kind, P) {
      const d = VEH[kind];
      const L = d.l;
      const W = d.w;
      const suv = kind === 'suv';
      const clr = suv ? 0.36 : 0.27;
      const bh = suv ? 0.78 : 0.6;
      const top = clr + bh;
      box(B, 'solid', 0, clr + bh / 2, 0, W, bh, L, P);
      let c0 = -L * 0.22;
      let c1 = L * 0.25;
      if (kind === 'hatch') [c0, c1] = [-L * 0.16, L * 0.47];
      else if (kind === 'estate' || suv) [c0, c1] = [-L * 0.2, L * 0.45];
      const ch = suv ? 0.62 : 0.5;
      const cz = (c0 + c1) / 2;
      const cl = c1 - c0;
      box(B, 'solid', 0, top + ch / 2, cz, W - 0.18, ch, cl, K.glass);
      box(B, 'solid', 0, top + ch + 0.035, cz + 0.06, W - 0.26, 0.07, cl - 0.3, P);
      box(B, 'solid', 0, top + ch / 2, cz + cl * 0.08, W - 0.16, ch, 0.14, P);
      for (const z of [-1, 1]) box(B, 'solid', 0, clr + 0.1, z * (L / 2 - 0.07), W + 0.04, 0.2, 0.16, K.trim);
      plates(B, L, clr + 0.32, clr + 0.2);
      const wr = suv ? 0.38 : 0.32;
      const wz = L / 2 - (suv ? 0.95 : 0.82);
      for (const z of [-wz, wz]) for (const x of [-1, 1]) wheel(B, x * (W / 2 - 0.13), z, wr, 0.26);
      lamps(B, W, L, top - 0.13, clr + bh * 0.62);
      if (kind === 'taxi') box(B, 'glow', 0, top + ch + 0.16, cz, 0.62, 0.18, 0.26, C(0xffe066));
      if (suv) addGeo(B, 'solid', T.cylZ, 0, clr + bh * 0.55, L / 2 + 0.12, 0.34, 0.34, 0.22, 0, K.tyre);
      return { ind: [W / 2 - 0.06, top - 0.13, L / 2 + 0.02] };
    }
    function mVan(B, P) {
      const L = VEH.van.l;
      const W = VEH.van.w;
      box(B, 'solid', 0, 1.35, 0.45, W, 2.0, L - 0.9, P);
      box(B, 'solid', 0, 0.78, -L / 2 + 0.46, W - 0.04, 0.8, 0.92, P);
      addGeo(B, 'solid', T.box, 0, 1.66, -L / 2 + 0.98, W - 0.14, 0.82, 0.08, 0, K.glass, -0.35);
      for (const x of [-1, 1]) box(B, 'solid', x * (W / 2 + 0.005), 1.68, -L / 2 + 1.4, 0.02, 0.6, 0.8, K.glass);
      for (const z of [-1, 1]) box(B, 'solid', 0, 0.42, z * (L / 2 - 0.06), W + 0.04, 0.2, 0.16, K.trim);
      box(B, 'solid', 0, 1.35, L / 2 + 0.006, 0.03, 1.8, 0.02, K.trim);
      plates(B, L, 0.62, 0.5);
      for (const z of [-L / 2 + 0.85, L / 2 - 0.95]) for (const x of [-1, 1]) wheel(B, x * (W / 2 - 0.13), z, 0.36, 0.26);
      for (const x of [-1, 1]) {
        box(B, 'glow', x * (W / 2 - 0.12), 1.0, L / 2 + 0.01, 0.14, 0.45, 0.03, K.tail);
        box(B, 'glow', x * (W / 2 - 0.3), 0.92, -L / 2 - 0.01, 0.34, 0.13, 0.03, K.head);
      }
      return { ind: [W / 2 - 0.12, 1.32, L / 2 + 0.02] };
    }
    function mPickup(B, P) {
      const L = VEH.pickup.l;
      const W = VEH.pickup.w;
      box(B, 'solid', 0, 0.84, -L / 2 + 0.6, W, 0.92, 1.2, P);
      box(B, 'solid', 0, 0.84, -0.6, W, 0.92, 1.8, P);
      box(B, 'solid', 0, 1.6, -0.55, W - 0.12, 0.66, 1.6, K.glass);
      box(B, 'solid', 0, 1.96, -0.55, W - 0.16, 0.07, 1.5, P);
      box(B, 'solid', 0, 0.7, 1.55, W, 0.6, 2.5, P);
      box(B, 'solid', 0, 1.02, 1.55, W - 0.2, 0.06, 2.4, K.chassis);
      for (const x of [-1, 1]) box(B, 'solid', x * (W / 2 - 0.05), 1.22, 1.55, 0.1, 0.44, 2.5, P);
      box(B, 'solid', 0, 1.22, L / 2 - 0.05, W, 0.44, 0.1, P);
      for (const z of [-1, 1]) box(B, 'solid', 0, 0.45, z * (L / 2 - 0.05), W + 0.04, 0.2, 0.14, K.chrome);
      plates(B, L, 0.66, 0.6);
      for (const z of [-1.85, 1.75]) for (const x of [-1, 1]) wheel(B, x * (W / 2 - 0.13), z, 0.38, 0.28);
      for (const x of [-1, 1]) {
        box(B, 'glow', x * (W / 2 - 0.1), 1.08, L / 2 + 0.01, 0.14, 0.36, 0.03, K.tail);
        box(B, 'glow', x * (W / 2 - 0.3), 1.0, -L / 2 - 0.01, 0.36, 0.14, 0.03, K.head);
      }
      return { ind: [W / 2 - 0.1, 1.32, L / 2 + 0.02] };
    }
    function mBox(B, P, Q, works) {
      const L = VEH[works ? 'works' : 'box'].l;
      const W = VEH.box.w;
      box(B, 'solid', 0, 1.75, -L / 2 + 1.1, W - 0.1, 2.5, 2.2, P);
      box(B, 'solid', 0, 2.35, -L / 2 - 0.01, W - 0.3, 1.0, 0.04, K.glass);
      for (const x of [-1, 1]) box(B, 'solid', x * (W / 2 - 0.045), 2.35, -L / 2 + 0.9, 0.02, 0.8, 1.2, K.glass);
      box(B, 'solid', 0, 0.78, 0.6, 1.2, 0.36, L - 1.4, K.chassis);
      for (const x of [-1, 1]) wheel(B, x * (W / 2 - 0.2), -L / 2 + 1.0, 0.5, 0.3);
      for (const x of [-1, 1]) for (const xo of [0.2, 0.52]) wheel(B, x * (W / 2 - xo), L / 2 - 1.6, 0.5, 0.28);
      box(B, 'solid', 0, 0.55, L / 2 - 0.05, W - 0.1, 0.16, 0.1, K.chassis);
      plates(B, L, 0.72, 0.7);
      if (works) {
        box(B, 'solid', 0, 1.05, 1.1, W, 0.3, L - 2.3, K.chassis);
        box(B, 'solid', 0, 2.5, L / 2 - 0.35, 2.1, 2.0, 0.14, K.black);
        for (let i = 0; i < 6; i++) box(B, 'solid', -W / 2 + 0.2 + i * 0.4, 0.9, L / 2 + 0.01, 0.2, 0.36, 0.02, i % 2 ? K.amber : C(0xd12b2b));
        for (const x of [-0.7, 0.7]) box(B, 'glow', x, 3.08, -L / 2 + 1.2, 0.28, 0.18, 0.28, K.amber);
      } else {
        box(B, 'solid', 0, 2.45, 1.15, W, 3.0, L - 2.3, Q);
        box(B, 'solid', 0, 1.4, 1.15, W + 0.02, 0.24, L - 2.3, P);
        box(B, 'solid', 0, 2.45, L / 2 + 0.006, 0.03, 2.8, 0.02, K.trim);
        for (const x of [-1, 1]) box(B, 'glow', x * (W / 2 - 0.08), 3.9, L / 2 + 0.01, 0.1, 0.08, 0.03, K.amber);
      }
      for (const x of [-1, 1]) {
        box(B, 'glow', x * (W / 2 - 0.25), 0.78, L / 2 + 0.01, 0.3, 0.16, 0.03, K.tail);
        box(B, 'glow', x * (W / 2 - 0.35), 1.0, -L / 2 - 0.01, 0.36, 0.16, 0.03, K.head);
      }
      return { ind: [W / 2 - 0.08, 0.78, L / 2 + 0.02], arrow: works ? [0, 2.5, L / 2 - 0.27] : null };
    }
    function mLorry(B, P, Q, tanker) {
      const L = VEH[tanker ? 'tanker' : 'lorry'].l;
      const W = VEH.lorry.w;
      box(B, 'solid', 0, 2.0, -L / 2 + 1.2, W - 0.05, 2.9, 2.4, P);
      box(B, 'solid', 0, 3.75, -L / 2 + 1.5, W - 0.2, 0.6, 1.8, P);
      box(B, 'solid', 0, 2.55, -L / 2 - 0.01, W - 0.3, 1.1, 0.04, K.glass);
      for (const x of [-1, 1]) box(B, 'solid', x * (W / 2 - 0.02), 2.55, -L / 2 + 0.9, 0.02, 0.9, 1.1, K.glass);
      box(B, 'solid', 0, 0.85, 0.6, W - 0.3, 0.5, L - 1.4, K.chassis);
      if (tanker) {
        addGeo(B, 'solid', T.cylZ, 0, 2.35, 1.6, 1.22, 1.22, L - 3.4, 0, Q);
        box(B, 'solid', 0, 3.62, 1.6, 0.5, 0.12, L - 4, K.chassis);
      } else {
        box(B, 'solid', 0, 2.6, 1.4, W, 2.9, L - 2.8, Q);
        box(B, 'solid', 0, 2.75, 1.4, W + 0.02, 0.5, L - 6, P);
        box(B, 'solid', 0, 2.6, L / 2 + 0.006, 0.03, 2.7, 0.02, K.trim);
      }
      for (const x of [-1, 1]) {
        wheel(B, x * (W / 2 - 0.2), -L / 2 + 0.9, 0.52, 0.3);
        wheel(B, x * (W / 2 - 0.2), -L / 2 + 3.2, 0.52, 0.3);
        for (const z of [L / 2 - 3.6, L / 2 - 2.3, L / 2 - 1.0]) wheel(B, x * (W / 2 - 0.2), z, 0.5, 0.3);
      }
      box(B, 'solid', 0, 0.55, L / 2 - 0.08, W - 0.2, 0.14, 0.1, K.chassis);
      plates(B, L, 0.75, 0.8);
      for (const x of [-1, 1]) {
        box(B, 'glow', x * (W / 2 - 0.25), 0.88, L / 2 + 0.01, 0.34, 0.16, 0.03, K.tail);
        box(B, 'glow', x * (W / 2 - 0.35), 1.05, -L / 2 - 0.01, 0.38, 0.16, 0.03, K.head);
        box(B, 'glow', x * (W / 2 - 0.08), 3.95, L / 2 + 0.01, 0.1, 0.08, 0.03, K.amber);
      }
      return { ind: [W / 2 - 0.08, 0.88, L / 2 + 0.02] };
    }
    function mCoach(B, P) {
      const L = VEH.coach.l;
      const W = VEH.coach.w;
      box(B, 'solid', 0, 1.95, 0, W, 3.1, L, P);
      box(B, 'solid', 0, 2.55, -0.3, W + 0.03, 1.05, L - 1.6, K.glass);
      box(B, 'solid', 0, 2.3, -L / 2 - 0.01, W - 0.2, 1.7, 0.04, K.glass);
      box(B, 'solid', 0, 2.9, L / 2 + 0.01, W - 0.5, 0.7, 0.03, K.glass);
      box(B, 'solid', 0, 0.9, 0, W + 0.02, 0.18, L - 0.6, K.white);
      for (const z of [-L / 2 + 2.4, L / 2 - 3.0, L / 2 - 1.9]) for (const x of [-1, 1]) wheel(B, x * (W / 2 - 0.2), z, 0.5, 0.3);
      plates(B, L, 0.7, 0.6);
      for (const x of [-1, 1]) {
        box(B, 'glow', x * (W / 2 - 0.12), 1.2, L / 2 + 0.01, 0.16, 0.6, 0.03, K.tail);
        box(B, 'glow', x * (W / 2 - 0.35), 0.8, -L / 2 - 0.01, 0.4, 0.16, 0.03, K.head);
      }
      return { ind: [W / 2 - 0.1, 1.7, L / 2 + 0.02] };
    }
    function mCaravan(B, P) {
      const L = VEH.caravan.l;
      // Car at the front: shift the builder origin so the car model lands at the front.
      const shift = -L / 2 + 2.25;
      B.oz -= shift;
      mCar(B, 'car', P);
      B.oz += shift;
      box(B, 'solid', 0, 0.5, 0.15, 0.12, 0.08, 1.2, K.chassis);
      box(B, 'solid', 0, 1.55, 2.7, 2.2, 2.2, 5.2, K.cream);
      box(B, 'solid', 0, 1.15, 2.7, 2.22, 0.15, 5.2, P);
      box(B, 'solid', 0, 1.85, 2.4, 2.23, 0.55, 2.2, K.glass);
      for (const x of [-1, 1]) wheel(B, x * 1.0, 2.7, 0.32, 0.24);
      box(B, 'solid', 0, 0.7, L / 2 + 0.005, 0.52, 0.12, 0.03, K.plateR);
      for (const x of [-1, 1]) box(B, 'glow', x * 0.85, 0.75, L / 2 + 0.01, 0.3, 0.14, 0.03, K.tail);
      return { ind: [1.02, 0.75, L / 2 + 0.02] };
    }
    function mPlayer(B) {
      const L = 4.3;
      const W = 1.86;
      const P = C(0xff7b1c);
      box(B, 'solid', 0, 0.52, 0.05, W, 0.52, L - 0.1, P);
      addGeo(B, 'solid', T.box, 0, 0.66, -L / 2 + 0.5, W - 0.04, 0.22, 1.0, 0, P, 0.12);
      box(B, 'solid', 0, 0.98, 0.25, W - 0.26, 0.42, 1.9, K.glass);
      box(B, 'solid', 0, 1.21, 0.3, W - 0.34, 0.06, 1.45, P);
      for (const x of [-0.2, 0.2]) {
        box(B, 'solid', x, 0.785, -1.2, 0.16, 0.012, 1.6, K.black);
        box(B, 'solid', x, 1.243, 0.3, 0.16, 0.012, 1.45, K.black);
        box(B, 'solid', x, 0.785, 1.65, 0.16, 0.012, 0.8, K.black);
      }
      box(B, 'solid', 0, 1.03, L / 2 - 0.22, W - 0.1, 0.06, 0.36, K.black);
      for (const x of [-0.65, 0.65]) box(B, 'solid', x, 0.9, L / 2 - 0.22, 0.06, 0.2, 0.12, K.black);
      box(B, 'solid', 0, 0.3, 0, W + 0.02, 0.12, L - 1.2, K.black);
      for (const z of [-1, 1]) for (const x of [-1, 1]) wheel(B, x * (W / 2 - 0.1), z * 1.35, 0.34, 0.3);
      box(B, 'glow', 0, 0.72, L / 2 + 0.01, W - 0.3, 0.1, 0.03, K.tail);
      for (const x of [-1, 1]) {
        box(B, 'glow', x * (W / 2 - 0.3), 0.64, -L / 2 - 0.01, 0.4, 0.1, 0.03, K.head);
        addGeo(B, 'solid', T.cylZ, x * 0.45, 0.34, L / 2 + 0.03, 0.05, 0.05, 0.14, 0, K.chrome);
      }
      plates(B, L, 0.5, 0.42);
    }
    const MODELS = {
      car: (B, P) => mCar(B, 'car', P),
      hatch: (B, P) => mCar(B, 'hatch', P),
      estate: (B, P) => mCar(B, 'estate', P),
      suv: (B, P) => mCar(B, 'suv', P),
      taxi: (B) => mCar(B, 'taxi', C(0xf2c230)),
      van: mVan,
      pickup: mPickup,
      box: (B, P, Q) => mBox(B, P, Q, false),
      works: (B) => mBox(B, K.orange, K.orange, true),
      lorry: (B, P, Q) => mLorry(B, P, Q, false),
      tanker: (B, P) => mLorry(B, P, K.chrome, true),
      coach: mCoach,
      caravan: mCaravan,
    };
    // Paint is picked by number, so a car keeps its place in the list whichever look draws it.
    const CAR_PAINT = [0xc9ced4, 0xf2f2ee, 0x1d1f24, 0x1f3f7a, 0xb3202a, 0x5c6168, 0x2e7d7a, 0x2f5d3a, 0xd9b23a, 0x7a2340, 0x3a76c4, 0xe86a1c];
    const CAB_PAINT = [0xf2f2ee, 0x2c4f8f, 0xb5322b, 0x2f6e3f, 0xe0a326, 0x6b6f75, 0x1d1f24];
    const BOX_PAINT = [0xeeeeea, 0xd8dade, 0xf2f2ee, 0x3d6fb6, 0xc23a30, 0x2f6e3f];
    const vehCache = new Map();
    function vehicleGeo(type, paint, trim) {
      const key = `${type}|${paint}|${trim}`;
      let v = vehCache.get(key);
      if (!v) {
        const B = builder();
        const info = MODELS[type](B, C(paint), C(trim));
        v = { solid: keep(geoFrom(B.solid)), glow: keep(geoFrom(B.glow)), ind: info.ind, arrow: info.arrow };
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
      shadow.scale.set(def.w + 0.3, 1, def.l + 0.5);
      shadow.position.y = 0.03;
      group.add(shadow, new THREE.Mesh(v.solid, MAT.solid), new THREE.Mesh(v.glow, MAT.glow));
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
    const player = (() => {
      const B = builder();
      mPlayer(B);
      const group = new THREE.Group();
      group.rotation.order = 'YXZ';
      const body = new THREE.Group();
      body.rotation.order = 'YXZ';
      group.add(body);
      for (const g of meshesFrom(B, body)) keep(g);
      const shadow = new THREE.Mesh(PLANE.shadow, MAT.shadow);
      shadow.scale.set(2.2, 1, 4.8);
      shadow.position.y = 0.03;
      group.add(shadow);
      scene.add(group);
      return { group, body };
    })();

    // Cones live in one instanced mesh so a lane closure is a single draw call.
    const coneGeo = (() => {
      const B = builder();
      addGeo(B, 'solid', T.box, 0, 0.03, 0, 0.42, 0.06, 0.42, 0, C(0x1b1b1b));
      addGeo(B, 'solid', T.cone, 0, 0.42, 0, 0.17, 0.76, 0.17, 0, C(0xff6a10));
      addGeo(B, 'solid', T.cone, 0, 0.47, 0, 0.12, 0.2, 0.12, 0, C(0xf5f5f5));
      return keep(geoFrom(B.solid));
    })();
    const coneMesh = new THREE.InstancedMesh(coneGeo, MAT.cone, MAX_CONES);
    coneMesh.count = 0;
    coneMesh.frustumCulled = false;
    scene.add(coneMesh);
    // ---------------------------------------------------------------- themes
    const ground = (side, d, s) => at(s, (side < 0 ? X.uL - 0.35 : X.on1 + 0.35) + side * d, THEME.height(side, d, s));
    const PINES = [0x2f5a2c, 0x3b6b33, 0x264d27, 0x45733a].map(C);
    function pine(B, p, H, col, snow) {
      addGeo(B, 'solid', T.pole, p[0], p[1] + H * 0.12, p[2], 0.25, H * 0.25, 0.25, 0, C(0x5b3d26));
      addGeo(B, 'solid', T.cone, p[0], p[1] + H * 0.5, p[2], H * 0.3, H * 0.62, H * 0.3, 0, col);
      addGeo(B, 'solid', T.cone, p[0], p[1] + H * 0.76, p[2], H * 0.21, H * 0.46, H * 0.21, 0, snow ? K.white : shade(col, 1.12));
    }
    function lampPost(B, s, u, armDir, rnd, double) {
      const p = at(s, u, 0);
      const yaw = yawAt(s);
      addGeo(B, 'solid', T.pole, p[0], p[1] + 5, p[2], 0.12, 10, 0.12, 0, C(0x3a3d44));
      for (const dir of double ? [-1, 1] : [armDir]) {
        const a = at(s, u + dir * 1.2, 9.9);
        box(B, 'solid', a[0], a[1], a[2], 2.4, 0.14, 0.14, C(0x3a3d44), yaw);
        const hd = at(s, u + dir * 2.3, 9.75);
        box(B, 'glow', hd[0], hd[1], hd[2], 0.8, 0.16, 0.34, C(0xfff0c8), yaw);
        // A pool of light on the road under the lamp.
        const c = [at(s - 9, u + dir * 2.3 - 9, 0.04), at(s - 9, u + dir * 2.3 + 9, 0.04), at(s + 9, u + dir * 2.3 + 9, 0.04), at(s + 9, u + dir * 2.3 - 9, 0.04)];
        quad(B, 'pool', c[0], c[1], c[2], c[3], [0.42, 0.3, 0.16], [0, 0], [1, 0], [1, 1], [0, 1]);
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
      quad(B, 'solid', [pts[0][0], y1, pts[0][1]], [pts[1][0], y1, pts[1][1]], [pts[2][0], y1, pts[2][1]], [pts[3][0], y1, pts[3][1]], C(0x1c1e26));
      if (hgt > 90) box(B, 'glow', c[0], y1 + 1.5, c[2], 0.8, 0.8, 0.8, C(0xff2a2a));
    }

    const THEMES = {
      forest: {
        D: [0, 2, 5, 9, 15, 24, 36, 52, 75, 105, 145, 200, 270, 360],
        height(side, d, s) {
          if (d < 2) return -0.25;
          const nz = noise2(s * 0.012 + side * 50, d * 0.04);
          return (d - 2) * 0.1 + nz * 5 * Math.min(1, d / 30) + Math.max(0, d - 90) * 0.28;
        },
        color(side, d, hgt, slope, s) {
          const g = mix(C(0x5f8f3e), C(0x4a7a33), hash2(Math.floor(s / 10) * 3 + side, Math.floor(d / 3)));
          return d < 2 ? shade(g, 0.85) : g;
        },
        median: C(0x5a8a3c),
        decor(B, s0, s1, rnd, dens) {
          for (const side of [-1, 1]) {
            for (let i = 0; i < 24 * dens; i++) {
              const s = s0 + rnd() * CHUNK;
              const d = 5 + Math.pow(rnd(), 1.5) * 220;
              const p = ground(side, d, s);
              if (rnd() < 0.86) pine(B, p, 9 + rnd() * 10, PINES[Math.floor(rnd() * PINES.length)]);
              else {
                const H = 7 + rnd() * 5;
                addGeo(B, 'solid', T.pole, p[0], p[1] + H * 0.3, p[2], 0.18, H * 0.6, 0.18, 0, C(0xe6e2d6));
                addGeo(B, 'solid', T.ico, p[0], p[1] + H * 0.72, p[2], H * 0.28, H * 0.34, H * 0.28, rnd() * 3, C(0x7aa64a));
              }
            }
            if (rnd() < 0.5) {
              const p = ground(side, 4 + rnd() * 30, s0 + rnd() * CHUNK);
              addGeo(B, 'solid', T.ico, p[0], p[1] + 0.3, p[2], 1 + rnd(), 0.8 + rnd() * 0.6, 1 + rnd(), rnd() * 3, C(0x8a8d86));
            }
          }
          // A few shrubs in the central reservation.
          for (let i = 0; i < 3 * dens; i++) {
            const s = s0 + rnd() * CHUNK;
            const p = at(s, lerp(X.uR + 1.5, X.on0 - 1.5, rnd()), 0);
            addGeo(B, 'solid', T.ico, p[0], p[1] + 0.5, p[2], 0.9, 0.8, 0.9, rnd() * 3, C(0x3f6b30));
          }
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
          if (slope > 1.2) return mix(C(0xe7e4da), C(0xcfcabd), hash2(Math.floor(s / 5), d));
          if (side < 0 && d > 12) return C(0x8c7f63);
          return mix(C(0x7aa356), C(0x6a9448), hash2(Math.floor(s / 10) + side, Math.floor(d / 4)));
        },
        median: C(0x7aa356),
        decor(B, s0, s1, rnd, dens) {
          // Fence posts along the cliff edge, rocks in the surf, cottages and gorse on top.
          for (let s = Math.ceil(s0 / 5) * 5; s < s1; s += 5) {
            const p = ground(-1, 5.5, s);
            addGeo(B, 'solid', T.box, p[0], p[1] + 0.5, p[2], 0.12, 1.0, 0.12, 0, C(0x6b5639));
          }
          for (let i = 0; i < 3 * dens; i++) {
            const s = s0 + rnd() * CHUNK;
            const p = at(s, X.uL - 14 - rnd() * 40, 0);
            addGeo(B, 'solid', T.ico, p[0], SEA_Y + rnd(), p[2], 2 + rnd() * 3, 1.5 + rnd() * 2, 2 + rnd() * 3, rnd() * 3, C(0x9a958a));
          }
          for (let i = 0; i < 10 * dens; i++) {
            const p = ground(1, 20 + rnd() * 200, s0 + rnd() * CHUNK);
            addGeo(B, 'solid', T.ico, p[0], p[1] + 0.4, p[2], 1.2 + rnd(), 0.8, 1.2 + rnd(), rnd() * 3, rnd() < 0.4 ? C(0xc8b23a) : C(0x4f7a37));
          }
          if (rnd() < 0.35 * dens) {
            const s = s0 + rnd() * CHUNK;
            const p = ground(1, 30 + rnd() * 70, s);
            const yaw = yawAt(s) + (rnd() - 0.5) * 0.6;
            box(B, 'solid', p[0], p[1] + 2, p[2], 9, 4, 6, C(0xf1efe8), yaw);
            for (const dir of [-1, 1]) {
              addGeo(B, 'solid', T.box, p[0] + Math.sin(yaw) * dir * 1.5, p[1] + 4.9, p[2] + Math.cos(yaw) * dir * 1.5, 9.4, 0.25, 3.6, yaw, C(0x4b5563), dir * 0.55);
            }
          }
        },
      },
      desert: {
        D: [0, 2, 6, 12, 20, 32, 50, 75, 110, 160, 230, 320],
        height(side, d, s) {
          if (d < 2) return -0.1;
          return noise2(s * 0.008 + side * 31, d * 0.02) * 2.2 - 0.3;
        },
        color(side, d, hgt, slope, s) {
          return mix(C(0xd8955a), C(0xc4794a), hash2(Math.floor(s / 12) + side * 5, Math.floor(d / 6)) * 0.8);
        },
        median: C(0xcf8a52),
        decor(B, s0, s1, rnd, dens) {
          for (const side of [-1, 1]) {
            for (let i = 0; i < 5 * dens; i++) {
              const p = ground(side, 6 + rnd() * 160, s0 + rnd() * CHUNK);
              const H = 3 + rnd() * 4;
              const green = C(0x4f7a3a);
              addGeo(B, 'solid', T.pole, p[0], p[1] + H / 2, p[2], 0.35, H, 0.35, 0, green);
              for (const dir of [-1, 1]) {
                if (rnd() < 0.3) continue;
                const ay = p[1] + H * (0.35 + rnd() * 0.25);
                addGeo(B, 'solid', T.pole, p[0] + dir * 0.6, ay, p[2], 0.22, 0.3, 0.22, 0, green, 0, Math.PI / 2);
                addGeo(B, 'solid', T.pole, p[0] + dir * 0.85, ay + 0.6, p[2], 0.22, 1.3, 0.22, 0, green);
              }
            }
            for (let i = 0; i < 9 * dens; i++) {
              const p = ground(side, 3 + rnd() * 200, s0 + rnd() * CHUNK);
              const big = rnd() < 0.3;
              addGeo(B, 'solid', T.ico, p[0], p[1] + (big ? 0.8 : 0.25), p[2], big ? 2 + rnd() * 2 : 0.6, big ? 1.5 + rnd() : 0.45, big ? 2 + rnd() * 2 : 0.6, rnd() * 3, big ? C(0xa8553a) : C(0x8a7a45));
            }
          }
          for (let s = Math.ceil(s0 / 45) * 45; s < s1; s += 45) {
            const p = ground(-1, 10, s);
            const yaw = yawAt(s);
            addGeo(B, 'solid', T.pole, p[0], p[1] + 4.5, p[2], 0.14, 9, 0.14, 0, C(0x5a4030));
            box(B, 'solid', p[0], p[1] + 8.4, p[2], 2.2, 0.14, 0.14, C(0x5a4030), yaw);
          }
          for (let i = 0; i < 2 * dens; i++) {
            const p = at(s0 + rnd() * CHUNK, lerp(X.uR + 1.5, X.on0 - 1.5, rnd()), 0);
            addGeo(B, 'solid', T.ico, p[0], p[1] + 0.25, p[2], 0.6, 0.45, 0.6, rnd() * 3, C(0x8a7a45));
          }
          if (rnd() < 0.07) {
            const side = rnd() < 0.5 ? -1 : 1;
            const s = s0 + rnd() * CHUNK;
            const p = ground(side, 170 + rnd() * 80, s);
            const w = 60 + rnd() * 60;
            const hh = 40 + rnd() * 40;
            box(B, 'solid', p[0], p[1] + hh / 2 - 2, p[2], w, hh, w * 0.8, C(0xa8553a), yawAt(s) + rnd());
            box(B, 'solid', p[0], p[1] + hh - 1, p[2], w * 0.9, 3, w * 0.72, C(0x8e4430), yawAt(s) + rnd());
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
          const n = hash2(Math.floor(s / 8) + side * 3, Math.floor(d / 5));
          if (slope > 1.05 && n > 0.25) return mix(C(0x6f757c), C(0x878d94), n);
          return mix(C(0xf2f5f8), C(0xdde5ee), n);
        },
        median: C(0xe8edf2),
        decor(B, s0, s1, rnd, dens) {
          for (const side of [-1, 1]) {
            for (let i = 0; i < 20 * dens; i++) {
              const s = s0 + rnd() * CHUNK;
              const d = 6 + Math.pow(rnd(), 1.4) * 140;
              if (d < 45 && inTunnel(s, 20)) continue;
              const p = ground(side, d, s);
              pine(B, p, 7 + rnd() * 8, PINES[Math.floor(rnd() * PINES.length)], true);
            }
            for (let i = 0; i < 3 * dens; i++) {
              const p = ground(side, 8 + rnd() * 120, s0 + rnd() * CHUNK);
              addGeo(B, 'solid', T.ico, p[0], p[1] + 1, p[2], 2 + rnd() * 3, 2 + rnd() * 2, 2 + rnd() * 3, rnd() * 3, C(0x777d84));
            }
          }
          for (let s = Math.ceil(s0 / 25) * 25; s < s1; s += 25) {
            if (inTunnel(s)) continue;
            const p = at(s, X.uL - 0.7, 0);
            addGeo(B, 'solid', T.box, p[0], p[1] + 0.8, p[2], 0.08, 1.6, 0.08, 0, C(0x1d1f22));
            addGeo(B, 'solid', T.box, p[0], p[1] + 1.5, p[2], 0.09, 0.3, 0.09, 0, C(0xff6a10));
          }
        },
      },
      city: {
        D: [0, 1.0, 1.05, 8, 25, 55, 100, 160, 240, 330],
        height(side, d) {
          return d <= 1.0 ? 0 : -18;
        },
        color(side, d, hgt, slope, s) {
          if (slope > 3) return C(0x5d6068);
          return mix(C(0x16171d), C(0x23252e), hash2(Math.floor(s / 20) + side, Math.floor(d / 10)));
        },
        median: C(0x5d6068),
        decor(B, s0, s1, rnd, dens) {
          for (const side of [-1, 1]) {
            for (let i = 0; i < 3 * dens; i++) {
              const s = s0 + rnd() * CHUNK;
              const d = 12 + Math.pow(rnd(), 0.8) * 210;
              const hgt = 22 + Math.pow(rnd(), 2) * 150 + d * 0.15;
              const t = 0.55 + rnd() * 0.45;
              building(B, s, side, d, 16 + rnd() * 20, 16 + rnd() * 20, hgt, [t, t * (0.9 + rnd() * 0.1), Math.min(1, t * 1.1)], rnd);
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
              box(B, 'solid', p[0], p[1], p[2], 3, 17.4, 2, C(0x4c4f57), yawAt(s));
            }
          }
          for (let s = s0; s < s1 - 1e-6; s += STEP) {
            const f = G.forks.length ? forkAt(s) || forkAt(s + STEP) : null;
            const spans = f ? [[X.uL - 1.1, f.uB - 1e-4], [f.uB + 1e-4, X.on1 + 1.1]] : [[X.uL - 1.1, X.on1 + 1.1]];
            for (const [ua, ub] of spans) quad(B, 'solid', at(s, ua, -0.9), at(s, ub, -0.9), at(s + STEP, ub, -0.9), at(s + STEP, ua, -0.9), C(0x3c3f47));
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
          quad(B, 'terrain', at(s, X.uR + 0.3, -0.12), at(s, X.on0 - 0.3, -0.12), at(sb, X.on0 - 0.3, -0.12), at(sb, X.uR + 0.3, -0.12), THEME.median, [0, tv(s)], [mw, tv(s)], [mw, tv(sb)], [0, tv(sb)]);
        }
        else quad(B, 'solid', at(s, X.uR, 0), at(s, X.on0, 0), at(sb, X.on0, 0), at(sb, X.uR, 0), C(0x55585e));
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
          addGeo(B, 'solid', T.box, p[0], p[1] + 0.55, p[2], 0.14, 1.1, 0.14, 0, K.white);
          addGeo(B, 'glow', T.box, p[0], p[1] + 0.95, p[2] + 0.075, 0.08, 0.14, 0.02, yawAt(s), C(0xff8a1a));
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
          box(over, 'solid', p[0], p[1] + 3.7, p[2], 0.35, 7.4, 0.35, C(0x8a8f97), yawAt(s));
        }
        const m = at(s, (uA + uB) / 2, 6.5);
        box(over, 'solid', m[0], m[1], m[2], uB - uA, 0.5, 0.5, C(0x8a8f97), yawAt(s));
        const back = at(s + 0.12, 0, 8.4);
        box(over, 'solid', back[0], back[1], back[2], 7.8, 4.0, 0.15, C(0x2b2f36), yawAt(s));
        above(new THREE.Mesh(PLANE.sign, MAT.signs[Math.floor(s / 1000) % MAT.signs.length]), s, 0, 8.4);
      }
      // Forks: warning signs, then the gap, island and cushion.
      for (const f of G.forks) {
        for (const ahead of [480, 240]) {
          const s = f.s0 - ahead;
          if (s < s0 || s >= s1) continue;
          for (const u of [X.uL - 1.4, X.uR + 0.3]) {
            const p = at(s, u, 0);
            addGeo(B, 'solid', T.box, p[0], p[1] + 1.2, p[2], 0.1, 2.4, 0.1, 0, C(0x8a8f97));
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
          addGeo(B, 'solid', T.box, p[0], p[1] + 1.2, p[2], 0.1, 2.4, 0.1, 0, C(0x8a8f97));
          extra(new THREE.Mesh(PLANE.works, MAT.worksSign), s, u, 3.4);
        }
      }
      if (city && rnd() < 0.3) {
        const side = rnd() < 0.5 ? -1 : 1;
        const s = s0 + rnd() * CHUNK;
        const u = side < 0 ? X.uL - 7 : X.on1 + 7;
        const p = at(s, u, -18);
        box(B, 'solid', p[0], p[1] + 13, p[2], 0.5, 26, 0.5, C(0x2a2c33));
        extra(new THREE.Mesh(PLANE.neon, MAT.neon[Math.floor(rnd() * MAT.neon.length)]), s, u, 11, -side * 0.45);
      }
      const geos = [...meshesFrom(B, group), ...meshesFrom(over, overhead)];
      group.add(overhead);
      scene.add(group);
      return { group, geos, overhead };
    }
    const STUD = { white: C(0xe6ebef), red: C(0xff3a30), amber: C(0xffa62a) };
    function overpass(B, s) {
      const yaw = yawAt(s);
      const city = G.map.theme === 'city';
      const face = city ? C(0x2c2f37) : C(0xb3afa6);
      const under = city ? C(0x1d1f25) : C(0x8a867e);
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
          box(B, 'glow', q[0], q[1], q[2], uB - uA, 0.12, 0.05, C(0x48e0ff), yaw);
        }
      }
    }
    /** `u` is a sideways position, or a function of s for barriers that move (fork islands). */
    function guardrail(B, s0, s1, u, face) {
      const col = C(0xb4bac2);
      const uf = typeof u === 'function' ? u : () => u;
      const step = Math.min(STEP, s1 - s0);
      for (let s = s0; s < s1 - 1e-6; s += step) {
        const sb = Math.min(s1, s + step);
        if (inTunnel(s + step / 2)) continue;
        quad(B, 'solid', at(s, uf(s), 0.48), at(sb, uf(sb), 0.48), at(sb, uf(sb), 0.82), at(s, uf(s), 0.82), col);
      }
      for (let s = Math.ceil(s0 / 4) * 4; s < s1; s += 4) {
        if (inTunnel(s)) continue;
        const p = at(s, uf(s) - face * 0.12, 0);
        addGeo(B, 'solid', T.box, p[0], p[1] + 0.42, p[2], 0.12, 0.84, 0.12, yawAt(s), C(0x6d727a));
      }
    }
    function concrete(B, s0, s1, u, hgt) {
      const col = C(0xc9c6bd);
      const side = C(0xb2afa6);
      const uf = typeof u === 'function' ? u : () => u;
      const step = Math.min(STEP, s1 - s0);
      for (let s = s0; s < s1 - 1e-6; s += step) {
        const sb = Math.min(s1, s + step);
        const ua = uf(s);
        const ub = uf(sb);
        quad(B, 'solid', at(s, ua - 0.3, 0), at(sb, ub - 0.3, 0), at(sb, ub - 0.11, hgt), at(s, ua - 0.11, hgt), side);
        quad(B, 'solid', at(s, ua + 0.3, 0), at(sb, ub + 0.3, 0), at(sb, ub + 0.11, hgt), at(s, ua + 0.11, hgt), side);
        quad(B, 'solid', at(s, ua - 0.11, hgt), at(sb, ub - 0.11, hgt), at(sb, ub + 0.11, hgt), at(s, ua + 0.11, hgt), col);
      }
    }

    // ---------------------------------------------------------------- fork scenery
    const ISLAND = { forest: C(0x5f8f3e), coast: C(0x7aa356), desert: C(0xd8955a), alpine: C(0xe7e4da), city: C(0x1b1c22) };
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
      const line = C(0xdcdcd6);
      const kerb = C(0xb9bcc2);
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
          quad(B, 'solid', at(sa, iLa, 0), at(sb, iLb, 0), at(sb, iLb, -18), at(sa, iLa, -18), C(0x3c3f47));
          quad(B, 'solid', at(sb, iRb, 0), at(sa, iRa, 0), at(sa, iRa, -18), at(sb, iRb, -18), C(0x3c3f47));
          quad(B, 'terrain', at(sa, iLa, -18), at(sa, iRa, -18), at(sb, iRb, -18), at(sb, iLb, -18), ISLAND.city, [0, sa / 4], [(iRa - iLa) / 4, sa / 4], [(iRb - iLb) / 4, sb / 4], [0, sb / 4]);
        } else {
          quad(B, 'solid', at(sa, iLa, 0), at(sb, iLb, 0), at(sb, iLb, 0.15), at(sa, iLa, 0.15), kerb);
          quad(B, 'solid', at(sb, iRb, 0), at(sa, iRa, 0), at(sa, iRa, 0.15), at(sb, iRb, 0.15), kerb);
          const tb = Math.floor(sa / 1000) * 1000;
          quad(B, 'terrain', at(sa, iLa, 0.15), at(sa, iRa, 0.15), at(sb, iRb, 0.15), at(sb, iLb, 0.15), ISLAND[G.map.theme] || ISLAND.forest, [0, (sa - tb) / 4], [(iRa - iLa) / 4, (sa - tb) / 4], [(iRb - iLb) / 4, (sb - tb) / 4], [0, (sb - tb) / 4]);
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
          box(B, 'solid', p[0], p[1], p[2], 1.1, 0.9, 0.74, i % 2 ? C(0x1d1f22) : C(0xf2c21a), yawAt(sc));
        }
        const p = at(f.sN - 3.05, f.uB, 0.6);
        box(B, 'glow', p[0], p[1], p[2], 1.1, 0.5, 0.04, C(0xffc21a), yawAt(f.sN));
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
          box(B, 'solid', p[0], p[1] + H / 2, p[2], w - 12, H, 20.5, mix(C(0xa0503a), C(0x8c4230), hz), yawAt(s + 10));
          box(B, 'solid', p[0], p[1] + H + 1, p[2], (w - 12) * 0.92, 2, 19, C(0x7e3a2a), yawAt(s + 10));
        } else if (theme === 'city' && w > 18 && env > 0 && hz < 0.6) {
          const H = 30 + 120 * hash2(f.seed % 911, Math.floor(s / 40));
          const p = at(s + 10, f.uB, -18);
          const fw = Math.min(w - 8, 26);
          box(B, 'solid', p[0], p[1] + H / 2, p[2], fw, H, 16, C(0x2a2c33), yawAt(s + 10));
          for (let y = 6; y < H - 2; y += 7) {
            const q = at(s + 1.9, f.uB, -18 + y);
            box(B, 'glow', q[0], q[1], q[2], fw * 0.8, 1.2, 0.05, hash2(y, s) < 0.5 ? C(0xffd9a0) : C(0x9fd6ff), yawAt(s + 10));
          }
        } else if (theme === 'alpine' && w > 16 && env > 0 && hz < 0.5) {
          const H = 10 + 25 * env * hash2(f.seed % 733, Math.floor(s / 20));
          const p = at(s + 10, f.uB + (hz - 0.25) * (w - 16), 0);
          const rad = Math.min(w - 8, 22) / 2;
          addGeo(B, 'solid', T.peak, p[0], p[1] + H / 2, p[2], rad, H, 9, hz * 6, C(0x6d7580));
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
        if (theme === 'forest') pine(B, p, 8 + rnd() * 9, PINES[Math.floor(rnd() * PINES.length)]);
        else if (theme === 'alpine') {
          if (rnd() < 0.6) pine(B, p, 6 + rnd() * 7, PINES[Math.floor(rnd() * PINES.length)], true);
          else addGeo(B, 'solid', T.ico, p[0], p[1] + 0.6, p[2], 1.5 + rnd() * 2, 1.2 + rnd(), 1.5 + rnd() * 2, rnd() * 3, C(0x777d84));
        } else if (theme === 'desert') {
          const H = 3 + rnd() * 3;
          addGeo(B, 'solid', T.pole, p[0], p[1] + H / 2, p[2], 0.35, H, 0.35, 0, C(0x4f7a3a));
          if (rnd() < 0.6) addGeo(B, 'solid', T.pole, p[0] + 0.7, p[1] + H * 0.6, p[2], 0.22, 1.3, 0.22, 0, C(0x4f7a3a));
        } else addGeo(B, 'solid', T.ico, p[0], p[1] + 0.4, p[2], 1.2 + rnd(), 0.8, 1.2 + rnd(), rnd() * 3, rnd() < 0.4 ? C(0xc8b23a) : C(0x4f7a37));
      }
    }
    function buildTunnels(B, over, s0, s1) {
      for (const t of G.tunnels) {
        const a = Math.max(s0, t.s0);
        const b = Math.min(s1, t.s1);
        if (a >= b) continue;
        const uA = X.uL - 0.3;
        const uB = X.on1 + 0.3;
        const tile = C(0xc9c3b2);
        const dark = C(0x3b3e44);
        for (let s = a; s < b - 1e-6; s = Math.min(b, s + STEP)) {
          const sn = Math.min(b, s + STEP);
          for (const [u, dir] of [
            [uA, 1],
            [uB, -1],
          ]) {
            quad(B, 'solid', at(s, u, 0), at(sn, u, 0), at(sn, u, 2.6), at(s, u, 2.6), tile);
            quad(B, 'solid', at(s, u, 2.6), at(sn, u, 2.6), at(sn, u, 5.6), at(s, u, 5.6), dark);
            quad(over, 'solid', at(s, u, 5.6), at(sn, u, 5.6), at(sn, u + dir * 1.6, 6.7), at(s, u + dir * 1.6, 6.7), dark);
          }
          quad(over, 'solid', at(s, uA + 1.6, 6.7), at(sn, uA + 1.6, 6.7), at(sn, uB - 1.6, 6.7), at(s, uB - 1.6, 6.7), C(0x2c2e33));
          quad(over, 'solid', at(s, uA - 26, 15), at(sn, uA - 26, 15), at(sn, uB + 26, 15), at(s, uB + 26, 15), C(0xeef2f6));
        }
        for (let s = Math.ceil(a / 7) * 7; s < b; s += 7) {
          for (const u of [uA + 0.9, uB - 0.9]) {
            const p = at(s, u, 6.05);
            box(over, 'glow', p[0], p[1], p[2], 0.5, 0.12, 1.8, C(0xffcf7a), yawAt(s));
          }
        }
        for (const s of [t.s0, t.s1]) {
          if (s < s0 || s >= s1) continue;
          const rock = C(0x6d6a66);
          quad(B, 'solid', at(s, uA - 26, -2), at(s, uA, -2), at(s, uA, 15), at(s, uA - 26, 15), rock);
          quad(B, 'solid', at(s, uB, -2), at(s, uB + 26, -2), at(s, uB + 26, 15), at(s, uB, 15), rock);
          quad(over, 'solid', at(s, uA, 6.7), at(s, uB, 6.7), at(s, uB, 15), at(s, uA, 15), rock);
          const fr = C(0xa9a59b);
          quad(over, 'solid', at(s, uA - 0.8, 6.7), at(s, uB + 0.8, 6.7), at(s, uB + 0.8, 7.6), at(s, uA - 0.8, 7.6), fr);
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
    let sunSprite = null;
    let stars = null;
    /** Dress the scene for a road. game.js has already worked out its cross-section, X. */
    function setMap(m) {
      THEME = THEMES[m.theme];
      for (const d of mapDisposables) d.dispose();
      mapDisposables = [];
      const { LW } = X;
      const L = { ...LOOK[m.theme], ...m.look };
      // Sky gradient, fog and lights.
      scene.background = canvasTex(
        4,
        512,
        (g, w, hgt) => {
          const grad = g.createLinearGradient(0, 0, 0, hgt);
          grad.addColorStop(0, cssHex(L.skyTop));
          grad.addColorStop(0.4, cssHex(L.skyMid));
          grad.addColorStop(0.5, cssHex(L.horizon));
          grad.addColorStop(0.54, cssHex(L.fog));
          grad.addColorStop(1, cssHex(L.below));
          g.fillStyle = grad;
          g.fillRect(0, 0, w, hgt);
        },
        { keepFn: keepMap },
      );
      scene.fog.color.setHex(L.fog);
      scene.fog.near = L.fogNear;
      scene.fog.far = L.fogFar;
      hemi.color.setHex(L.hemiSky);
      hemi.groundColor.setHex(L.hemiGround);
      sun.color.setHex(L.sun);
      sun.position.set(L.sunDir[0], L.sunDir[1], L.sunDir[2]);
      sun.target.position.set(0, 0, 0);
      radioEl.textContent = m.radio;
      setDial(m.maxKmh);
      // Road texture: asphalt, lane lines, and an emissive copy of the lines for night driving.
      const drawRoad = (lines) => (g, w, hgt) => {
        const px = w / (LW + 2 * EDGE);
        if (!lines) {
          g.fillStyle = L.asphalt;
          g.fillRect(0, 0, w, hgt);
          // Repair patches and seams, then fine grit: detail that streams past at speed.
          for (let i = 0; i < 5; i++) {
            g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.035)';
            g.fillRect(Math.random() * w, Math.random() * hgt, (1 + Math.random() * 2.5) * px, (1.5 + Math.random() * 4) * (hgt / ROAD_TEX));
          }
          for (let i = 0; i < (9000 * w) / 512; i++) {
            g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.1)';
            g.fillRect(Math.random() * w, Math.random() * hgt, 1 + Math.random() * 2, 1 + Math.random() * 2);
          }
          g.fillStyle = 'rgba(0,0,0,0.18)';
          for (let k = 0; k < 2; k++) g.fillRect(0, (k * 0.5 + 0.3) * hgt, w, 1.5);
          for (let i = 0; i < m.lanes; i++) {
            for (const off of [-0.85, 0.85]) {
              g.fillStyle = 'rgba(0,0,0,0.12)';
              g.fillRect((EDGE + (i + 0.5) * m.laneW + off - 0.3) * px, 0, 0.6 * px, hgt);
            }
          }
        } else {
          g.fillStyle = '#000';
          g.fillRect(0, 0, w, hgt);
        }
        g.fillStyle = '#f1f1ec';
        g.fillRect((EDGE - 0.2) * px, 0, 0.2 * px, hgt);
        g.fillStyle = '#e8c547';
        g.fillRect((EDGE + LW) * px, 0, 0.2 * px, hgt);
        g.fillStyle = '#f1f1ec';
        for (let i = 1; i < m.lanes; i++) {
          const x = (EDGE + i * m.laneW - 0.075) * px;
          for (let k = 0; k < ROAD_TEX / DASH; k++) g.fillRect(x, ((k * DASH) / ROAD_TEX) * hgt, 0.15 * px, hgt * (3 / ROAD_TEX));
        }
      };
      // Wide custom roads get a wider texture, or their lane lines would be thinner than a pixel.
      const texW = Math.min(4096, Math.max(512, 2 ** Math.ceil(Math.log2(m.lanes * 110))));
      const roadTex = canvasTex(texW, 1024, drawRoad(false), { repeat: true, keepFn: keepMap });
      roadTex.wrapS = THREE.ClampToEdgeWrapping;
      roadTex.anisotropy = Math.min(16, maxAniso);
      const lineTex = canvasTex(texW, 1024, drawRoad(true), { repeat: true, keepFn: keepMap });
      lineTex.wrapS = THREE.ClampToEdgeWrapping;
      MAT.road.map = roadTex;
      MAT.road.emissiveMap = lineTex;
      MAT.road.emissive.setHex(L.night ? 0x5a5a55 : 0x000000);
      MAT.road.needsUpdate = true;
      // Gantry signs with made-up place names.
      MAT.signs = m.signs.map((lines) => {
        const tex = canvasTex(
          512,
          256,
          (g, w, hgt) => {
            g.fillStyle = '#1d4fa5';
            g.fillRect(0, 0, w, hgt);
            g.strokeStyle = '#f4f4f0';
            g.lineWidth = 8;
            g.strokeRect(12, 12, w - 24, hgt - 24);
            g.fillStyle = '#f4f4f0';
            g.font = 'bold 44px Arial, sans-serif';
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
        return keepMap(new THREE.MeshBasicMaterial({ map: tex }));
      });
      buildBackdrop(m);
    }

    function buildBackdrop(m) {
      if (backdrop) {
        scene.remove(backdrop);
        backdrop = null;
      }
      if (sea) scene.remove(sea);
      if (sunSprite) scene.remove(sunSprite);
      if (stars) scene.remove(stars);
      sea = sunSprite = stars = null;
      const L = { ...LOOK[m.theme], ...m.look };
      const rnd = mulberry(m.level * 1013);
      const B = builder();
      const hz = C(L.horizon);
      backdrop = new THREE.Group();
      const ring = (n, r0, r1, fn) => {
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + rnd() * 0.1;
          const r = r0 + rnd() * (r1 - r0);
          fn(Math.cos(a) * r, Math.sin(a) * r, (r - r0) / (r1 - r0 || 1));
        }
      };
      if (m.theme === 'forest') {
        ring(46, 1500, 2100, (x, z, f) => {
          const H = 160 + rnd() * 300;
          const W = 260 + rnd() * 280;
          addGeo(B, 'solid', T.peak, x, H / 2 - 50, z, W, H, W, rnd() * 3, mix(C(0x4f7a5e), hz, 0.38 + f * 0.3));
        });
      } else if (m.theme === 'coast') {
        ring(18, 1700, 2300, (x, z, f) => {
          if (x > -200) return; // headlands only out over the sea, on the left
          const H = 60 + rnd() * 90;
          addGeo(B, 'solid', T.peak, x, H / 2 - 30, z, 400 + rnd() * 300, H, 300, rnd() * 3, mix(C(0x6f8f6a), hz, 0.5 + f * 0.2));
        });
        // A lighthouse on a far headland, and a few boats.
        const lx = -900;
        const lz = -1400;
        addGeo(B, 'solid', T.peak, lx, 10, lz, 220, 80, 160, 0, mix(C(0x6f8f6a), hz, 0.45));
        for (let i = 0; i < 6; i++) addGeo(B, 'solid', T.pole, lx, 50 + i * 7, lz, 5 - i * 0.3, 7, 5 - i * 0.3, 0, mix(i % 2 ? C(0xf2f2ee) : C(0xc8302b), hz, 0.3));
        for (let i = 0; i < 7; i++) {
          const bx = -300 - rnd() * 900;
          const bz = -200 - rnd() * 1600;
          addGeo(B, 'solid', T.box, bx, SEA_Y + 1, bz, 3, 1.5, 9, 0.3, C(0xf2f2ee));
          addGeo(B, 'solid', T.peak, bx, SEA_Y + 6, bz, 2.5, 9, 0.3, 0, C(0xfafafa));
        }
        sea = new THREE.Mesh(keepMap(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2)), keepMap(new THREE.MeshPhongMaterial({ color: 0x2a7ea8, shininess: 90, specular: 0x9fd6ff })));
        sea.position.y = SEA_Y;
        scene.add(sea);
      } else if (m.theme === 'desert') {
        ring(34, 1400, 2200, (x, z, f) => {
          const w = 120 + rnd() * 280;
          const H = 60 + rnd() * 120;
          addGeo(B, 'solid', T.box, x, H / 2 - 60, z, w, H + 80, w * 0.7, rnd() * 3, mix(C(0xa0503a), hz, 0.35 + f * 0.3));
          addGeo(B, 'solid', T.box, x, H - 18, z, w * 0.92, 6, w * 0.64, rnd() * 3, mix(C(0x7e3a2a), hz, 0.35 + f * 0.3));
        });
        const ground2 = new THREE.Mesh(keepMap(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2)), keepMap(new THREE.MeshLambertMaterial({ color: 0xcf8a52 })));
        ground2.userData.follow = -2.5;
        sea = ground2;
        scene.add(sea);
      } else if (m.theme === 'alpine') {
        ring(40, 1400, 2300, (x, z, f) => {
          const H = 450 + rnd() * 500;
          const W = 340 + rnd() * 300;
          const yaw = rnd() * 3;
          addGeo(B, 'solid', T.peak, x, H / 2 - 80, z, W, H, W, yaw, mix(C(0x5d6670), hz, 0.62 + f * 0.2));
          addGeo(B, 'solid', T.peak, x, H - 80 - H * 0.2, z, W * 0.4, H * 0.4, W * 0.4, yaw, mix(C(0xffffff), hz, 0.4));
        });
      } else if (m.theme === 'city') {
        const W2 = builder();
        ring(110, 1200, 1900, (x, z, f) => {
          const w = 40 + rnd() * 80;
          const H = 60 + Math.pow(rnd(), 1.6) * 360;
          const t = 0.55 - f * 0.2;
          const pts = [
            [x - w / 2, z - w / 2],
            [x + w / 2, z - w / 2],
            [x + w / 2, z + w / 2],
            [x - w / 2, z + w / 2],
          ];
          for (let i = 0; i < 4; i++) {
            const a = pts[i];
            const b = pts[(i + 1) % 4];
            quad(W2, 'win', [a[0], -90, a[1]], [b[0], -90, b[1]], [b[0], H, b[1]], [a[0], H, a[1]], [t, t, t * 1.1], [0, 0], [w / 40, 0], [w / 40, (H + 50) / 40], [0, (H + 50) / 40]);
          }
          if (H > 300) box(B, 'glow', x, H + 4, z, 4, 4, 4, C(0xff2a2a));
        });
        const geo = keepMap(geoFrom(W2.win));
        backdrop.add(new THREE.Mesh(geo, MAT.backdropWin));
        // Stars.
        const pos = [];
        for (let i = 0; i < 500; i++) {
          const a = rnd() * Math.PI * 2;
          const e = 0.12 + rnd() * 1.3;
          pos.push(Math.cos(a) * Math.cos(e) * 2600, Math.sin(e) * 2600, Math.sin(a) * Math.cos(e) * 2600);
        }
        const sg = keepMap(new THREE.BufferGeometry());
        sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        stars = new THREE.Points(sg, keepMap(new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, fog: false })));
        backdrop.add(stars);
        stars = null;
        const ground2 = new THREE.Mesh(keepMap(new THREE.PlaneGeometry(9000, 9000).rotateX(-Math.PI / 2)), keepMap(new THREE.MeshLambertMaterial({ color: 0x15161c })));
        ground2.userData.follow = -18.6;
        sea = ground2;
        scene.add(sea);
      }
      if (B.solid.p.length) backdrop.add(new THREE.Mesh(keepMap(geoFrom(B.solid)), MAT.backdrop));
      if (B.glow.p.length) backdrop.add(new THREE.Mesh(keepMap(geoFrom(B.glow)), keepMap(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }))));
      scene.add(backdrop);
      if (L.sprite) {
        const col = L.sprite.color;
        const tex = canvasTex(
          256,
          256,
          (g, s) => {
            const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
            grad.addColorStop(0, `rgba(${col},1)`);
            grad.addColorStop(0.22, `rgba(${col},1)`);
            grad.addColorStop(0.3, `rgba(${col},0.45)`);
            grad.addColorStop(1, `rgba(${col},0)`);
            g.fillStyle = grad;
            g.fillRect(0, 0, s, s);
          },
          { keepFn: keepMap },
        );
        sunSprite = new THREE.Sprite(keepMap(new THREE.SpriteMaterial({ map: tex, fog: false, depthWrite: false, transparent: true })));
        sunSprite.scale.setScalar(L.sprite.size);
        const d = new THREE.Vector3(...(L.sprite.dir || L.sunDir)).normalize();
        sunSprite.userData.dir = d;
        scene.add(sunSprite);
      }
    }

    // ================================================================ effects
    const particles = (() => {
      function system(n, color, size, additive) {
        const pos = new Float32Array(n * 3).fill(-1e5);
        const geo = keep(new THREE.BufferGeometry());
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        const mat = keep(
          new THREE.PointsMaterial({ color, size, map: softTex, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, opacity: additive ? 1 : 0.55 }),
        );
        const pts = new THREE.Points(geo, mat);
        pts.frustumCulled = false;
        scene.add(pts);
        return { pts, pos, vel: new Float32Array(n * 3), life: new Float32Array(n), n, i: 0, gravity: additive ? -14 : 1.2, drag: additive ? 1.5 : 0.8 };
      }
      const api = {
        sparks: system(320, 0xffb347, 0.22, true),
        smoke: system(140, 0x6c6c70, 3.2, false),
        emit(P, x, y, z, vx, vy, vz, life) {
          const i = (P.i = (P.i + 1) % P.n);
          P.pos[i * 3] = x;
          P.pos[i * 3 + 1] = y;
          P.pos[i * 3 + 2] = z;
          P.vel[i * 3] = vx;
          P.vel[i * 3 + 1] = vy;
          P.vel[i * 3 + 2] = vz;
          P.life[i] = life;
        },
        update(dt) {
          for (const P of [api.sparks, api.smoke]) {
            const damp = Math.exp(-P.drag * dt);
            for (let i = 0; i < P.n; i++) {
              if (P.life[i] <= 0) continue;
              P.life[i] -= dt;
              if (P.life[i] <= 0) {
                P.pos[i * 3 + 1] = -1e5;
                continue;
              }
              P.vel[i * 3] *= damp;
              P.vel[i * 3 + 1] = P.vel[i * 3 + 1] * damp + P.gravity * dt;
              P.vel[i * 3 + 2] *= damp;
              P.pos[i * 3] += P.vel[i * 3] * dt;
              P.pos[i * 3 + 1] += P.vel[i * 3 + 1] * dt;
              P.pos[i * 3 + 2] += P.vel[i * 3 + 2] * dt;
            }
            P.pts.geometry.attributes.position.needsUpdate = true;
          }
        },
        clear() {
          for (const P of [api.sparks, api.smoke]) {
            P.life.fill(0);
            P.pos.fill(-1e5);
            P.pts.geometry.attributes.position.needsUpdate = true;
          }
        },
      };
      return api;
    })();
    function sparkBurst(p, n, side) {
      const r = G.run;
      const dx = rdx(r.s);
      const nn = Math.sqrt(1 + dx * dx);
      for (let i = 0; i < n; i++) {
        const sp = r.speed * (0.55 + Math.random() * 0.35);
        const lat = (side || (Math.random() - 0.5) * 2) * (1 + Math.random() * 3);
        particles.emit(particles.sparks, p[0], p[1], p[2], (dx / nn) * sp + lat / nn + (Math.random() - 0.5) * 2, 1 + Math.random() * 4, (-1 / nn) * sp + (lat * dx) / nn + (Math.random() - 0.5) * 2, 0.25 + Math.random() * 0.35);
      }
    }

    // Speed streaks around the camera.
    const LINES = 90;
    const lineData = new Float32Array(LINES * 6);
    const lineState = [];
    const lineGeo = keep(new THREE.BufferGeometry());
    lineGeo.setAttribute('position', new THREE.BufferAttribute(lineData, 3));
    const lineMat = keep(new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    const speedLines = new THREE.LineSegments(lineGeo, lineMat);
    speedLines.frustumCulled = false;
    camera.add(speedLines);
    for (let i = 0; i < LINES; i++) {
      const a = Math.random() * Math.PI * 2;
      const rad = 1.4 + Math.random() * 4.5;
      lineState.push({ x: Math.cos(a) * rad * 1.6, y: Math.sin(a) * rad, z: -Math.random() * 70 });
    }
    function updateSpeedLines(dt, v) {
      const kmh = v * 3.6;
      lineMat.opacity = clamp((kmh - 130) / 230, 0, 0.4);
      speedLines.visible = lineMat.opacity > 0.01;
      if (!speedLines.visible) return;
      const len = 1 + v * 0.07;
      for (let i = 0; i < LINES; i++) {
        const L = lineState[i];
        L.z += v * 1.1 * dt;
        if (L.z > 1) {
          const a = Math.random() * Math.PI * 2;
          const rad = 1.4 + Math.random() * 4.5;
          L.x = Math.cos(a) * rad * 1.6;
          L.y = Math.sin(a) * rad;
          L.z = -60 - Math.random() * 20;
        }
        lineData.set([L.x, L.y, L.z, L.x, L.y, L.z - len], i * 6);
      }
      lineGeo.attributes.position.needsUpdate = true;
    }
    const rand = () => Math.random() - 0.5;
    /** The cloud when you hit something square. */
    function crashSmoke(p) {
      for (let i = 0; i < 26; i++) particles.emit(particles.smoke, p[0], p[1], p[2], rand() * 4, 1 + Math.random() * 3, rand() * 4 - G.run.speed * 0.2, 1.6 + Math.random());
    }
    /** What trails off the car while it spins to a stop. */
    function wreckSmoke(p) {
      particles.emit(particles.smoke, p[0], p[1], p[2], rand() * 2, 1.5 + Math.random() * 2, rand() * 2, 1.4);
    }

    // ================================================================ each frame
    let W = 1;
    let H = 1;
    /** The mirror's place in the interior drawing, which covers the screen from the bottom up. */
    function mirrorRect() {
      const scale = Math.max(W / 1600, H / 900);
      const ox = (W - 1600 * scale) / 2;
      const oy = H - 900 * scale;
      const w = 320 * scale;
      const hh = 78 * scale;
      return { x: ox + 640 * scale, y: Math.max(8, oy + 66 * scale), w, h: hh };
    }
    // ---------------------------------------------------------------- speed blur
    // On High graphics the scene renders into a target, then one full-screen pass smears it
    // outwards from the middle in proportion to speed, with a little colour fringing at the
    // edges. The centre stays sharp, so you can still read the traffic ahead.
    const flatCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const post = { rt: null, size: new THREE.Vector2(), scene: new THREE.Scene() };
    post.mat = keep(
      new THREE.ShaderMaterial({
        uniforms: { tDiffuse: { value: null }, amount: { value: 0 }, fringe: { value: 0 }, center: { value: new THREE.Vector2(0.5, 0.52) } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: `
          uniform sampler2D tDiffuse;
          uniform float amount;
          uniform float fringe;
          uniform vec2 center;
          varying vec2 vUv;
          void main() {
            vec2 d = vUv - center;
            float r = length(d * vec2(1.0, 0.7));
            float k = amount * smoothstep(0.1, 0.75, r);
            vec3 acc = vec3(0.0);
            for (int i = 0; i < 8; i++) {
              acc += texture2D(tDiffuse, vUv - d * (k * float(i) / 7.0)).rgb;
            }
            acc /= 8.0;
            float f = fringe * smoothstep(0.3, 0.85, r);
            acc.r = mix(acc.r, texture2D(tDiffuse, vUv - d * (k * 0.5 + f)).r, 0.5);
            acc.b = mix(acc.b, texture2D(tDiffuse, vUv - d * (k * 0.5 - f)).b, 0.5);
            gl_FragColor = vec4(acc, 1.0);
          }`,
        depthTest: false,
        depthWrite: false,
      }),
    );
    const postQuad = new THREE.Mesh(keep(new THREE.PlaneGeometry(2, 2)), post.mat);
    postQuad.frustumCulled = false;
    post.scene.add(postQuad);
    function renderScene(blur) {
      if (blur < 0.002) {
        renderer.render(scene, camera);
        return;
      }
      renderer.getDrawingBufferSize(post.size);
      if (!post.rt) post.rt = new THREE.WebGLRenderTarget(post.size.x, post.size.y, { samples: 4 });
      else if (post.rt.width !== post.size.x || post.rt.height !== post.size.y) post.rt.setSize(post.size.x, post.size.y);
      renderer.setRenderTarget(post.rt);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      post.mat.uniforms.tDiffuse.value = post.rt.texture;
      post.mat.uniforms.amount.value = blur;
      post.mat.uniforms.fringe.value = blur * 0.06;
      renderer.render(post.scene, flatCam);
    }

    /** Body roll. game.js has already put the car on the road. */
    function poseCar() {
      const r = G.run;
      player.body.rotation.z = r.crash ? r.crash.roll : -r.steer * GRIP * 0.0012;
    }
    /** The car's interior. */
    function dash(view, kmh) {
      cockpit.hidden = view !== 'cockpit';
      wheelEl.setAttribute('transform', `rotate(${(G.run.steer * 65).toFixed(1)} 800 950)`);
      needleEl.setAttribute('transform', `rotate(${(-120 + clamp(kmh / dialMax, 0, 1) * 240).toFixed(1)})`);
      digEl.textContent = String(Math.round(kmh));
    }
    const drawMirror = G.mirror({ renderer, scene, player, keep, before: () => (speedLines.visible = false) });
    /** Draw the frame. `v` is the speed to show, in m/s: 0 when the car is not being driven. */
    function draw(dt, view, v) {
      const r = G.run;
      const fade = G.tunnelFade;
      // Things that follow the camera.
      if (backdrop) backdrop.position.set(camera.position.x, 0, camera.position.z);
      if (sea) sea.position.set(camera.position.x, sea.userData.follow != null ? G.floorY(r.s, sea.userData.follow) : SEA_Y, camera.position.z);
      if (sunSprite) sunSprite.position.copy(camera.position).addScaledVector(sunSprite.userData.dir, 2000);
      // From high above, the haze starts at the ground rather than at the camera.
      scene.fog.near = G.map.look.fogNear + G.fogLift;
      scene.fog.far = G.map.look.fogFar + G.fogLift;
      // Tunnels dim the daylight; night roads and tunnels switch the headlights on.
      const L = LOOK[G.map.theme];
      hemi.intensity = L.hemi * (1 - fade * 0.55);
      sun.intensity = L.sunI * (1 - fade * 0.8);
      headlight.intensity = G.map.look.night ? 1.6 : fade * 1.2;
      const hp = at(r.s + 1.5, r.u, 0.8);
      headlight.position.set(hp[0], hp[1], hp[2]);
      const ht = at(r.s + 40, r.u, 0);
      headlight.target.position.set(ht[0], ht[1], ht[2]);
      particles.update(dt);
      updateSpeedLines(dt, v);
      const low = G.prefs.quality === 'low';
      const rush = clamp((v * 3.6 - 120) / 240, 0, 1);
      renderScene(low || G.calm ? 0 : rush * rush * 0.07);
      const live = view === 'cockpit' && !low;
      G.mirrorEl.hidden = !live;
      if (live) drawMirror(mirrorRect());
    }

    return {
      id: 'classic',
      canvas,
      interior: cockpit,
      camera,
      // Where this look differs from the cameras in game.js (CAM_BASE), in the units of the camera menu.
      // `pull` is how far speed draws the chase camera in and down.
      cam: {
        cockpit: { fov: 72, widen: 20, side: 0.32 },
        roof: { fov: 74, widen: 22 },
        bumper: { fov: 74, widen: 22 },
        chase: { fov: 64, widen: 18, back: 6.2, height: 2.05, aim: 0.85, lean: 0, pull: [0.6, 0.25] },
      },
      vignette: [220, 0.75], // km/h over 150 at which the edges are darkest, and how dark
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
      setQuality(low) {
        renderer.setPixelRatio(low ? 0.7 : Math.min(window.devicePixelRatio || 1, 1.5));
      },
      resize(w, hgt) {
        W = w;
        H = hgt;
        renderer.setSize(W, H, false);
      },
      /** Where the mirror glass is, and the gap to leave under it for the warnings. */
      get mirror() {
        return mirrorRect();
      },
      mirrorGap: 10,
      /** How far under the road the flat floor lies, if this road has one. */
      get floor() {
        return sea && sea.userData.follow != null ? sea.userData.follow : null;
      },
      // The road cards on the start screen: the swatch is a plain blend of the two colours.
      swatch: () => '',
      ui: (m) => LOOK[m.theme].ui,
      dispose() {
        for (const d of mapDisposables) d.dispose();
        for (const d of disposables) d.dispose && d.dispose();
        if (post.rt) post.rt.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
      },
      // For the tests.
      look: 'classic',
      scale: 1,
      dialLabels: () => [...dialLabels.children].map((l) => l.textContent),
    };
  };
})();
