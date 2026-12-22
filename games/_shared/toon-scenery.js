// Low-poly scenery builder shared by Apex Circuit and Fast Lane, for the materials in ink.js.
//
//   const kit = WorkGames.toonScenery(THREE);
//   kit.setPalette('desert');               // kit.PAL is now that scene's colours as [r, g, b]
//   const B = kit.builder();                // collects triangles, sorted by the material they need
//   kit.cactus(B, [x, y, z], 5, rnd);
//   new THREE.Mesh(kit.geoFrom(B.solid), material);
(function () {
  'use strict';
  const WG = window.WorkGames || (window.WorkGames = {});

  WG.toonScenery = function (THREE) {
    const made = [];
    const keep = (x) => (made.push(x), x);

    // ---------------------------------------------------------------- colours
    const colorCache = new Map();
    /** [r, g, b] from 0xrrggbb or '#rrggbb'. */
    function C(hex) {
      let c = colorCache.get(hex);
      if (!c) {
        const n = typeof hex === 'string' ? parseInt(hex.slice(1), 16) : hex;
        c = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
        colorCache.set(hex, c);
      }
      return c;
    }
    const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const shade = (c, f) => [c[0] * f, c[1] * f, c[2] * f];
    const pick = (list, rnd) => list[Math.floor(rnd() * list.length)];

    // ---------------------------------------------------------------- shapes
    // Everything static is merged into a few vertex-coloured meshes per chunk, so a whole stretch
    // of road with its trees, barriers and buildings costs a handful of draw calls.
    function tpl(geo) {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      g.computeVertexNormals();
      geo.dispose();
      return keep(g);
    }
    const T = {
      // `tpl` gives each face its own flat normal.
      box: tpl(new THREE.BoxGeometry(1, 1, 1)),
      wheel: tpl(new THREE.CylinderGeometry(1, 1, 1, 12).rotateZ(Math.PI / 2)),
      cylZ: tpl(new THREE.CylinderGeometry(1, 1, 1, 10).rotateX(Math.PI / 2)),
      pole: tpl(new THREE.CylinderGeometry(1, 1, 1, 6)),
      cone: tpl(new THREE.ConeGeometry(1, 1, 7, 1, true)),
      peak: tpl(new THREE.ConeGeometry(1, 1, 6)),
      ico: tpl(new THREE.IcosahedronGeometry(1, 0)),
      blob: keep(new THREE.IcosahedronGeometry(1, 1)), // smooth, so it shades as one round shape
      mesa: tpl(new THREE.CylinderGeometry(0.8, 1, 1, 9)),
    };
    const bucket = () => ({ p: [], n: [], c: [], t: [] });
    const builder = (ox = 0, oy = 0, oz = 0) => ({ ox, oy, oz, solid: bucket(), rock: bucket(), terrain: bucket(), glow: bucket(), road: bucket(), win: bucket(), pool: bucket() });

    function tri(B, key, a, b, c, col, ta, tb, tc) {
      const k = B[key];
      const ax = a[0] - B.ox;
      const ay = a[1] - B.oy;
      const az = a[2] - B.oz;
      const bX = b[0] - B.ox;
      const bY = b[1] - B.oy;
      const bZ = b[2] - B.oz;
      const cX = c[0] - B.ox;
      const cY = c[1] - B.oy;
      const cZ = c[2] - B.oz;
      const ux = bX - ax;
      const uy = bY - ay;
      const uz = bZ - az;
      const vx = cX - ax;
      const vy = cY - ay;
      const vz = cZ - az;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      k.p.push(ax, ay, az, bX, bY, bZ, cX, cY, cZ);
      k.n.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
      k.c.push(col[0], col[1], col[2], col[0], col[1], col[2], col[0], col[1], col[2]);
      if (ta) k.t.push(ta[0], ta[1], tb[0], tb[1], tc[0], tc[1]);
    }
    function quad(B, key, a, b, c, d, col, ta, tb, tc, td) {
      tri(B, key, a, b, c, col, ta, tb, tc);
      tri(B, key, a, c, d, col, ta, tc, td);
    }
    const _v = new THREE.Vector3();
    const _n = new THREE.Vector3();
    const _m = new THREE.Matrix4();
    const _nm = new THREE.Matrix3();
    const _q = new THREE.Quaternion();
    const _e = new THREE.Euler();
    const _p = new THREE.Vector3();
    const _s = new THREE.Vector3();
    /** Add a template shape at world position (x, y, z), scaled and turned. */
    function addGeo(B, key, geo, x, y, z, sx, sy, sz, yaw, col, pitch = 0, roll = 0) {
      _e.set(pitch, yaw, roll, 'YXZ');
      _q.setFromEuler(_e);
      _p.set(x - B.ox, y - B.oy, z - B.oz);
      _s.set(sx, sy, sz);
      _m.compose(_p, _q, _s);
      _nm.getNormalMatrix(_m);
      const pos = geo.attributes.position;
      const nor = geo.attributes.normal;
      const k = B[key];
      for (let i = 0; i < pos.count; i++) {
        _v.fromBufferAttribute(pos, i).applyMatrix4(_m);
        _n.fromBufferAttribute(nor, i).applyMatrix3(_nm).normalize();
        k.p.push(_v.x, _v.y, _v.z);
        k.n.push(_n.x, _n.y, _n.z);
        k.c.push(col[0], col[1], col[2]);
      }
    }
    const box = (B, key, x, y, z, sx, sy, sz, col, yaw = 0, pitch = 0) => addGeo(B, key, T.box, x, y, z, sx, sy, sz, yaw, col, pitch);

    function geoFrom(k) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(k.p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(k.n, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(k.c, 3));
      if (k.t.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(k.t, 2));
      g.computeBoundingSphere();
      return g;
    }

    // ---------------------------------------------------------------- props
    // PAL is read when a prop is built, so they follow the current scene.
    /** A stack of chunky cones. Snow sits on top of each tier. */
    function pine(B, p, H, col, snow) {
      addGeo(B, 'solid', T.pole, p[0], p[1] + H * 0.1, p[2], H * 0.035, H * 0.24, H * 0.035, 0, kit.PAL.trunk);
      const turn = (p[0] * 1.7 + p[2]) % 3;
      for (const [y, r, t, f] of [[0.38, 0.33, 0.46, 0.86], [0.62, 0.255, 0.42, 1], [0.84, 0.17, 0.36, 1.16]]) {
        addGeo(B, 'solid', T.cone, p[0], p[1] + H * y, p[2], H * r, H * t, H * r, turn + y * 4, shade(col, f));
        if (snow) addGeo(B, 'solid', T.cone, p[0], p[1] + H * (y + t * 0.27), p[2], H * r * 0.56, H * t * 0.5, H * r * 0.56, turn + y * 4, WHITE);
      }
    }
    /** A round-headed tree: a dark mass with a lighter one on its sunny side. */
    function leafy(B, p, H, col) {
      addGeo(B, 'solid', T.pole, p[0], p[1] + H * 0.25, p[2], H * 0.035, H * 0.5, H * 0.035, 0, kit.PAL.trunk);
      addGeo(B, 'solid', T.blob, p[0], p[1] + H * 0.66, p[2], H * 0.32, H * 0.3, H * 0.32, 0, shade(col, 0.84));
      addGeo(B, 'solid', T.blob, p[0] - H * 0.1, p[1] + H * 0.8, p[2] + H * 0.08, H * 0.23, H * 0.21, H * 0.23, 1, shade(col, 1.08));
    }
    const bush = (B, p, r, col, rnd) => addGeo(B, 'solid', T.blob, p[0], p[1] + r * 0.35, p[2], r * (1 + rnd() * 0.4), r * 0.8, r * (1 + rnd() * 0.4), rnd() * 3, col);
    const boulder = (B, p, r, rnd, col = kit.PAL.rock) => addGeo(B, 'solid', T.ico, p[0], p[1] + r * 0.3, p[2], r * (1 + rnd() * 0.5), r * (0.7 + rnd() * 0.3), r * (1 + rnd() * 0.5), rnd() * 3, col);
    function cactus(B, p, H, rnd) {
      const green = pick(kit.PAL.leaf, rnd);
      const w = 0.42 + H * 0.03;
      const limb = (x, y, z, r, hh) => {
        addGeo(B, 'solid', T.pole, x, y + hh / 2, z, r, hh, r, 0, green);
        addGeo(B, 'solid', T.blob, x, y + hh, z, r, r, r, 0, green);
      };
      limb(p[0], p[1], p[2], w, H);
      for (const dir of [-1, 1]) {
        if (rnd() < 0.25) continue;
        const ay = p[1] + H * (0.35 + rnd() * 0.2);
        addGeo(B, 'solid', T.pole, p[0] + dir * 0.75, ay, p[2], w * 0.62, 1.1, w * 0.62, 0, green, 0, Math.PI / 2);
        limb(p[0] + dir * 1.25, ay, p[2], w * 0.62, 1 + H * 0.2);
      }
    }

    const WHITE = C('#fbfaf6');
    const kit = {
      /** The current scene's colours, as [r, g, b] (or lists of them). */
      PAL: null,
      setPalette(scene) {
        const conv = (v) => (Array.isArray(v) ? v.map(conv) : typeof v === 'string' && v[0] === '#' ? C(v) : v);
        kit.PAL = Object.fromEntries(Object.entries(WG.ink.SCENES[scene]).map(([k, v]) => [k, conv(v)]));
        return kit.PAL;
      },
      C, mix, shade, pick, T, builder, tri, quad, addGeo, box, geoFrom, pine, leafy, bush, boulder, cactus,
      dispose() {
        for (const g of made) g.dispose();
      },
    };
    return kit;
  };

  /** A thumbnail of a scene in a drawing style, for the menus. Returns SVG markup. */
  WG.toonScenery.swatch = function (scene, look) {
    const S = WG.ink.SCENES[scene];
    const L = WG.ink.LOOKS[look];
    const mono = L.mono;
    const pick2 = (c, g) => (mono ? g : c);
    const line = `stroke="${L.ink}" stroke-width="2.5" stroke-linejoin="round"`;
    const far = {
      forest: 'M-4 34L8 20L18 30L30 12L42 30L54 18L68 32L84 20V60H-4Z',
      coast: 'M-4 34H28Q40 24 52 30T84 14V60H-4Z',
      desert: 'M-4 34H6L9 16H26L29 34H44L47 20H60L64 34H84V60H-4Z',
      alpine: 'M-4 36L12 12L24 30L42 4L62 32L72 20L84 34V60H-4Z',
      city: 'M-4 36V20H8V28H16V8H28V24H36V14H46V30H54V4H66V22H74V16H84V60H-4Z',
    }[scene];
    return `<svg viewBox="0 0 80 56" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="80" height="56" fill="${pick2(L.fogHigh, '#e8e8e8')}"/><circle cx="60" cy="14" r="8" fill="${pick2(L.ui.hi, '#ffffff')}"/>
      <path d="${far}" fill="${pick2(scene === 'city' ? S.tower[3] : S.range[0], '#9a9a9a')}" ${line}/>${scene === 'city' ? `<path d="M1 25h2v3h-2zM19 13h2v3h-2zM23 20h2v3h-2zM39 19h2v3h-2zM57 9h2v3h-2zM61 16h2v3h-2zM57 24h2v3h-2zM77 21h2v3h-2z" fill="${pick2(S.win[0], '#ffffff')}"/>` : ''}
      <path d="M-4 38H84V60H-4Z" fill="${pick2(S.land[0], '#ffffff')}" ${line}/>
      <path d="M34 38H44L70 60H4Z" fill="${pick2(S.road, '#6a6a6a')}" ${line}/>
      <path d="M38.4 41H39.8L41 47H37ZM36.4 50H41.6L43 58H34.6Z" fill="${S.line}"/>
      <path d="M30 47H44L46 53H28Z" fill="${L.ui.a}" ${line}/></svg>`;
  };
})();
