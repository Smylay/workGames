// The parts that every look in rally-looks.html shares: the stage and the camera of the game itself (games/rally/draw.js),
// the recorded drive, a car body, and the hooks that a look fills in.
//
// A look is { sky, ground, thing, tree, puff, mark, post?, dabs?, setup?, sun } where the capitals of the matter are GLSL:
//   ground(...)   colour of the land, given the road coordinates and the weight of every surface at a point
//   thing(...)    colour of the car, posts and gates, given the part and the place on the car
(() => {
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const LOOKS = (window.LOOKS = window.LOOKS || {});

  // ---------------------------------------------------------------- GLSL that every shader starts with
  const COMMON = `
  precision highp float;
  uniform float uTime; uniform vec3 uSun; uniform vec3 uCar; uniform vec4 uCarQ; uniform vec2 uRes; uniform float uBrake;
  uniform sampler2D uShadow; uniform mat4 uShadowM;
  float hash1(float n){ return fract(sin(n*127.1)*43758.5453); }
  float hash2(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  vec2 hash22(vec2 p){ float n=hash2(p); return vec2(n,hash2(p+n+17.3)); }
  float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash2(i),hash2(i+vec2(1,0)),f.x),mix(hash2(i+vec2(0,1)),hash2(i+vec2(1,1)),f.x),f.y); }
  float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+vec2(17.1,9.2); a*=.5; } return s; }
  float sat(float x){ return clamp(x,0.,1.); }
  float aastep(float e,float x){ float w=max(fwidth(x)*.75,1e-5); return smoothstep(e-w,e+w,x); }
  // a line of width w (in the units of x) round every whole number of x/gap, never thinner than about a pixel, fading instead
  float lines(float x,float gap,float w){ float u=x/gap; float d=fwidth(u); float f=abs(fract(u+.5)-.5); float h=max(w/gap*.5,d*.5); return (1.-smoothstep(h-d*.6,h+d*.6,f))*min(1.,(w/gap*.5)/h+.25)*(1.-smoothstep(.25,.6,d)); }
  float lum(vec3 c){ return dot(c,vec3(.3,.59,.11)); }
  float shadowAt(vec3 p){ vec4 q=uShadowM*vec4(p,1.); vec3 s=q.xyz/q.w*.5+.5; if(s.x<0.||s.x>1.||s.y<0.||s.y>1.) return 1.;
    float t=0.; for(int i=0;i<9;i++){ vec2 o=vec2(float(i%3)-1.,float(i/3)-1.)/3072.; t+=step(s.z-.0016,texture2D(uShadow,s.xy+o*1.1).r); } 
    float e=max(abs(s.x-.5),abs(s.y-.5)); return mix(t/9.,1.,smoothstep(.42,.5,e)); }
  `;
  const VARY = `varying vec3 vP; varying vec3 vN; varying float vZ; varying vec4 vRoad; varying vec4 vA; varying vec4 vB; varying vec3 vO; varying float vPart; varying float vSeed; varying vec2 vUv;`;
  const GROUND_V = `uniform float uForce; attribute vec4 aRoad; attribute vec4 aA; attribute vec4 aB; ${VARY}
  void main(){ vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=normal; vRoad=aRoad; vA=aA; vB=aB; if(uForce>=0.){ vA=vec4(equal(vec4(0.,1.,2.,3.),vec4(uForce))); vB=vec4(equal(vec4(4.,5.,6.,99.),vec4(uForce))); vB.w=uForce>4.5?1.:0.; } vec4 e=viewMatrix*w; vZ=-e.z; vO=vec3(0.); vPart=0.; vSeed=0.; vUv=uv; gl_Position=projectionMatrix*e; }`;
  const THING_V = `attribute float aPart; uniform float uPart; attribute vec3 aCar; ${VARY}
  void main(){ vec4 p=vec4(position,1.); vec3 n=normal; vSeed=0.;
  #ifdef USE_INSTANCING
    p=instanceMatrix*p; n=normalize(mat3(instanceMatrix)*n); vSeed=fract(instanceMatrix[3].x*.37+instanceMatrix[3].z*.61);
  #endif
    vec4 w=modelMatrix*p; vP=w.xyz; vN=normalize(mat3(modelMatrix)*n); vO=aCar; vPart=uPart>=0.?uPart:aPart; vRoad=vec4(0.); vA=vec4(0.); vB=vec4(0.); vUv=uv; vec4 e=viewMatrix*w; vZ=-e.z; gl_Position=projectionMatrix*e; }`;

  // ---------------------------------------------------------------- the car
  // Parts: 0 body, 1 glass, 2 dark trim, 3 front lamps, 4 tail lamps, 5 tyre, 6 rim, 7 number plate, 8 arches and bumpers, 9 mudflaps
  const P = { body: 0, glass: 1, dark: 2, lamp: 3, tail: 4, tyre: 5, rim: 6, plate: 7, arch: 8, flap: 9 };
  function builder(THREE) {
    const pos = [], nor = [], part = [], uv = [];
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
    const tri = (p, q, r, id, uvs) => {
      a.set(...p); b.set(...q); c.set(...r);
      n.copy(b).sub(a).cross(c.clone().sub(a)).normalize();
      for (const [j, v] of [p, q, r].entries()) { pos.push(...v); nor.push(n.x, n.y, n.z); part.push(id); uv.push(...(uvs ? uvs[j] : [0, 0])); }
    };
    const quad = (p, q, r, s, id, uvs) => { tri(p, q, r, id, uvs && [uvs[0], uvs[1], uvs[2]]); tri(p, r, s, id, uvs && [uvs[0], uvs[2], uvs[3]]); };
    const add = (geo, id, m) => {
      const g = (geo.index ? geo.toNonIndexed() : geo.clone());
      if (m) g.applyMatrix4(m);
      const P0 = g.attributes.position, N0 = g.attributes.normal, U0 = g.attributes.uv;
      for (let i = 0; i < P0.count; i++) { pos.push(P0.getX(i), P0.getY(i), P0.getZ(i)); nor.push(N0.getX(i), N0.getY(i), N0.getZ(i)); part.push(id); uv.push(U0 ? U0.getX(i) : 0, U0 ? U0.getY(i) : 0); }
    };
    const box = (w, h, d, x, y, z, id, rz = 0) => add(new THREE.BoxGeometry(w, h, d), id, new THREE.Matrix4().makeRotationZ(rz).setPosition(x, y, z));
    /** Faces between rings of points; the rings run along the car. Normals are smoothed only a little, so edges stay crisp. */
    const loft = (rings, id) => {
      for (let i = 0; i < rings.length - 1; i++) {
        const A = rings[i], B = rings[i + 1];
        for (let j = 0; j < A.length - 1; j++) quad(A[j], A[j + 1], B[j + 1], B[j], id);
      }
    };
    const done = () => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('aCar', new THREE.Float32BufferAttribute(pos.slice(), 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 1));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      return g;
    };
    return { tri, quad, add, box, loft, done };
  }
  /** Everything but the wheels. y = 0 is the road, x forward, z right. A made-up car: a short, square hatchback with box arches. */
  function carBody(THREE) {
    const B = builder(THREE);
    const S = [ // x, half widths at the sill, belt and deck, heights of the bottom, belt, shoulder and deck
      [2.02, 0.7, 0.74, 0.62, 0.3, 0.5, 0.62, 0.66], [1.93, 0.79, 0.82, 0.72, 0.22, 0.52, 0.7, 0.735], [1.2, 0.8, 0.85, 0.75, 0.2, 0.58, 0.79, 0.825], [0.72, 0.8, 0.85, 0.76, 0.2, 0.6, 0.84, 0.885],
      [-0.4, 0.8, 0.85, 0.77, 0.2, 0.62, 0.87, 0.92], [-1.5, 0.8, 0.85, 0.77, 0.2, 0.64, 0.88, 0.93], [-1.86, 0.78, 0.82, 0.74, 0.26, 0.64, 0.86, 0.9], [-1.96, 0.72, 0.77, 0.68, 0.36, 0.62, 0.8, 0.84]];
    const ring = ([x, s, b, d, y0, y1, y2, y3]) => {
      const half = [[y3 + 0.012, 0], [y3, d], [y2, b - 0.02], [y1, b], [y0 + 0.06, s], [y0, s - 0.07], [y0, 0]];
      return { r: half.map(([y, z]) => [x, y, z]), l: half.map(([y, z]) => [x, y, -z]) };
    };
    const rings = S.map(ring);
    B.loft(rings.map((q) => q.r).reverse(), P.body);
    B.loft(rings.map((q) => q.l), P.body);
    const cap = (q, flip) => { for (let j = 0; j < 6; j++) { const f = [q.r[j], q.r[j + 1], q.l[j + 1], q.l[j]]; if (flip) f.reverse(); B.quad(...f, P.body); } };
    cap(rings[0], false);
    cap(rings[rings.length - 1], true);
    // the cabin
    const lo = { f: 0.76, r: -1.78, w: 0.765, y: 0.885 }, hi = { f: 0.02, r: -1.4, w: 0.6, y: 1.36 };
    const c = (k, x, z) => [k === 'lo' ? lo[x] : hi[x], k === 'lo' ? lo.y + (x === 'r' ? 0.025 : 0) : hi.y - (x === 'r' ? 0.03 : 0), z * (k === 'lo' ? lo.w : hi.w)];
    const q4 = (p, q, r, s, id, inset, out) => {
      if (!inset) return B.quad(p, q, r, s, id);
      const at = (u, v) => p.map((_, i) => (p[i] * (1 - u) + q[i] * u) * (1 - v) + (s[i] * (1 - u) + r[i] * u) * v);
      const [u0, v0, u1, v1] = inset;
      const pts = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
      const A = new THREE.Vector3(...pts[1]).sub(new THREE.Vector3(...pts[0])).cross(new THREE.Vector3(...pts[3]).sub(new THREE.Vector3(...pts[0]))).normalize().multiplyScalar(out);
      return B.quad(...pts.map((v) => [v[0] + A.x, v[1] + A.y, v[2] + A.z]), id);
    };
    const front = [c('lo', 'f', 1), c('lo', 'f', -1), c('hi', 'f', -1), c('hi', 'f', 1)];
    const rear = [c('lo', 'r', -1), c('lo', 'r', 1), c('hi', 'r', 1), c('hi', 'r', -1)];
    const right = [c('lo', 'r', 1), c('lo', 'f', 1), c('hi', 'f', 1), c('hi', 'r', 1)];
    const left = [c('lo', 'f', -1), c('lo', 'r', -1), c('hi', 'r', -1), c('hi', 'f', -1)];
    B.quad(c('hi', 'f', 1), c('hi', 'f', -1), c('hi', 'r', -1), c('hi', 'r', 1), P.body);
    for (const f of [front, rear, right, left]) B.quad(...f, P.body);
    q4(...front, P.glass, [0.06, 0.08, 0.94, 0.94], 0.008);
    q4(...rear, P.glass, [0.09, 0.3, 0.91, 0.92], 0.008);
    q4(...right, P.glass, [0.09, 0.1, 0.4, 0.88], 0.008); q4(...right, P.glass, [0.46, 0.1, 0.92, 0.88], 0.008);
    q4(...left, P.glass, [0.08, 0.1, 0.54, 0.88], 0.008); q4(...left, P.glass, [0.6, 0.1, 0.91, 0.88], 0.008);
    // arches: a flat ring that stands out from the side, with a dark hole
    const sill = 0.2, wheelY = 0.32;
    for (const x of [1.16, -1.4]) for (const z of [-1, 1]) {
      const hole = new THREE.Shape(), flare = new THREE.Shape();
      const R0 = 0.385, a0 = Math.asin((sill - wheelY) / R0);
      hole.absarc(0, 0, R0, a0, Math.PI - a0, false);
      B.add(new THREE.ShapeGeometry(hole, 18), P.dark, new THREE.Matrix4().makeRotationY(z > 0 ? 0 : Math.PI).setPosition(x, wheelY, z * 0.858));
      const pts = [];
      for (let i = 0; i <= 18; i++) { const t = a0 + ((Math.PI - 2 * a0) * i) / 18; pts.push([Math.cos(t) * 0.375, Math.sin(t) * 0.375]); }
      const outer = [[-0.56, sill - wheelY], [-0.5, 0.2], [-0.34, 0.45], [0.34, 0.45], [0.5, 0.2], [0.56, sill - wheelY]];
      flare.moveTo(...outer[0]);
      for (const o of outer.slice(1)) flare.lineTo(...o);
      for (const o of pts) flare.lineTo(...o);
      const g = new THREE.ExtrudeGeometry(flare, { depth: 0.17, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.03, bevelSegments: 1 });
      B.add(g, P.arch, new THREE.Matrix4().makeTranslation(x, wheelY, z > 0 ? 0.735 : -0.905));
      B.box(0.03, 0.3, 0.27, x - 0.52, 0.22, z * 0.79, P.flap, 0.12);
    }
    // bumpers, splitter, sills, grille, bonnet vents, roof scoop, wing
    B.box(0.2, 0.15, 1.56, 1.98, 0.36, 0, P.arch); B.box(0.34, 0.04, 1.5, 1.95, 0.225, 0, P.dark); B.box(0.16, 0.17, 1.6, -1.97, 0.46, 0, P.arch);
    B.box(0.03, 0.13, 1.2, 2.02, 0.565, 0, P.dark); B.box(1.5, 0.07, 1.68, -0.12, 0.215, 0, P.dark);
    for (const z of [-0.3, 0.3]) { B.box(0.3, 0.02, 0.3, 1.15, 0.842, z, P.dark, -0.06); }
    B.box(0.3, 0.09, 0.42, -0.28, 1.39, 0, P.arch); B.box(0.02, 0.06, 0.34, -0.125, 1.39, 0, P.dark);
    B.box(0.36, 0.035, 1.42, -1.78, 1.45, 0, P.arch, 0.1); for (const z of [-0.7, 0.7]) B.box(0.44, 0.2, 0.03, -1.78, 1.42, z, P.arch); for (const z of [-0.4, 0.4]) B.box(0.1, 0.22, 0.05, -1.66, 1.35, z, P.dark);
    for (const z of [-1, 1]) B.box(0.12, 0.1, 0.17, 0.52, 0.99, z * 0.86, P.arch);
    B.add(new THREE.CylinderGeometry(0.045, 0.045, 0.16, 10).rotateZ(Math.PI / 2), P.dark, new THREE.Matrix4().makeTranslation(-2.04, 0.33, 0.45));
    // lamps: a pod of four on the nose, two square ones, and the tail
    const disc = (r, h, x, y, z, id) => B.add(new THREE.CylinderGeometry(r, r, h, 16).rotateZ(-Math.PI / 2), id, new THREE.Matrix4().makeTranslation(x, y, z));
    for (const z of [-0.45, -0.15, 0.15, 0.45]) { disc(0.125, 0.12, 2.1, 0.68, z, P.dark); disc(0.108, 0.02, 2.17, 0.68, z, P.lamp); }
    for (const z of [-0.62, 0.62]) B.box(0.03, 0.12, 0.2, 2.02, 0.565, z, P.lamp);
    for (const z of [-0.6, 0.6]) { B.box(0.04, 0.17, 0.3, -1.955, 0.72, z, P.tail); }
    B.box(0.02, 0.13, 0.5, -1.975, 0.7, 0, P.dark);
    // numbers on the doors and the roof
    for (const z of [-1, 1]) { const x0 = -0.62, x1 = 0.08, y0 = 0.36, y1 = 0.8, Z = z * 0.862; const u = [[0, 0], [1, 0], [1, 1], [0, 1]]; if (z > 0) B.quad([x0, y0, Z], [x1, y0, Z], [x1, y1, Z - 0.02], [x0, y1, Z - 0.02], P.plate, u); else B.quad([x1, y0, Z], [x0, y0, Z], [x0, y1, Z + 0.02], [x1, y1, Z + 0.02], P.plate, u); }
    return B.done();
  }
  function wheel(THREE, side) {
    const B = builder(THREE);
    const turn = new THREE.Matrix4().makeRotationX(Math.PI / 2);
    B.add(new THREE.CylinderGeometry(0.32, 0.32, 0.2, 28, 1, true), P.tyre, turn);
    B.add(new THREE.CylinderGeometry(0.295, 0.32, 0.02, 28, 1, true), P.tyre, new THREE.Matrix4().makeRotationX(side * Math.PI / 2).setPosition(0, 0, side * 0.11));
    B.add(new THREE.CircleGeometry(0.297, 28), P.tyre, new THREE.Matrix4().makeRotationY(side > 0 ? 0 : Math.PI).setPosition(0, 0, side * 0.12));
    B.add(new THREE.CircleGeometry(0.205, 24), P.rim, new THREE.Matrix4().makeRotationY(side > 0 ? 0 : Math.PI).setPosition(0, 0, side * 0.124));
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Matrix4().makeRotationZ((i * Math.PI) / 3).multiply(new THREE.Matrix4().makeTranslation(0.125, 0, side * 0.127));
      B.add(new THREE.BoxGeometry(0.1, 0.075, 0.004), P.dark, m);
    }
    B.add(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 10), P.dark, new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0, side * 0.13));
    B.add(new THREE.CircleGeometry(0.297, 20), P.dark, new THREE.Matrix4().makeRotationY(side > 0 ? Math.PI : 0).setPosition(0, 0, -side * 0.1));
    return B.done();
  }

  // ---------------------------------------------------------------- the stage in the coordinates a look needs
  const SLOT = { tarmac: 0, wet: 1, hardpack: 2, gravel: 3, mud: 4, snow: 5, ice: 6 };
  function coordinates(THREE, stage, mesh) {
    const g = mesh.geometry, p = g.attributes.position, n = p.count;
    const road = new Float32Array(n * 4), A = new Float32Array(n * 4), B = new Float32Array(n * 4);
    for (let v = 0; v < n; v++) {
      const x = p.getX(v), z = p.getZ(v);
      const c = clamp(Math.round((x - stage.minX) / stage.grid), 0, stage.gw - 1), r = clamp(Math.round((z - stage.minZ) / stage.grid), 0, stage.gh - 1);
      let i = stage.nearest(x, z), d, s;
      if (i >= 0) { const q = stage.locate(x, z); d = q.d; s = q.s; }
      else { i = stage.owner[r * stage.gw + c]; const e = -(x - stage.px[i]) * stage.tz[i] + (z - stage.pz[i]) * stage.tx[i]; d = Math.sign(e || 1) * stage.away[r * stage.gw + c]; s = i; }
      road.set([d, s, stage.half[i], Math.abs(d)], v * 4);
      for (let j = -5; j <= 5; j++) {
        const q = stage.styles[clamp(i + j, 0, stage.n - 1)];
        const slot = SLOT[stage.override || q.surface];
        if (slot < 4) A[v * 4 + slot] += 1 / 11; else B[v * 4 + slot - 4] += 1 / 11;
      }
      let cold = 0;
      for (let j = -14; j <= 14; j += 2) cold += stage.styles[clamp(i + j, 0, stage.n - 1)].verge === 'drift' ? 1 / 15 : 0;
      B[v * 4 + 3] = cold;
    }
    g.setAttribute('aRoad', new THREE.BufferAttribute(road, 4));
    g.setAttribute('aA', new THREE.BufferAttribute(A, 4));
    g.setAttribute('aB', new THREE.BufferAttribute(B, 4));
  }

  // ---------------------------------------------------------------- the recorded car
  const SURF = () => window.Rally.SURFACES;
  function player(Rally) {
    const { frames } = window.DRIVE;
    const model = Rally.makeCar((x, z, o) => o); // only for its fixed numbers
    const car = { hang: model.hang, wheels: model.wheels.map((w) => ({ i: w.i, axle: w.axle, bx: w.bx, bz: w.bz, g: { surface: {} } })) };
    car.at = (n) => {
      const q = frames[clamp(n, 0, frames.length - 1)];
      [car.x, car.y, car.z, car.vx, car.vy, car.vz, car.qx, car.qy, car.qz, car.qw, car.slide, car.gLong, car.brake, car.forward, car.gear, car.rpm] = q;
      const { qx: x, qy: y, qz: z, qw: w } = car;
      car.f = [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)];
      car.u = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)];
      car.r = [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
      car.heading = Math.atan2(-car.f[2], car.f[0]);
      car.speed = Math.hypot(car.vx, car.vy, car.vz);
      car.wheels.forEach((k, i) => {
        const o = 16 + i * 12;
        [k.s, k.steer, k.angle, k.load, k.rub, k.down, k.px, k.py, k.pz, k.spin, k.vx] = q.slice(o, o + 11);
        const s = SURF()[q[o + 11]];
        k.g.surface = { a: s, b: s, t: 0 };
      });
      return car;
    };
    car.frames = frames.length;
    return car;
  }

  window.BASE = { COMMON, VARY, GROUND_V, THING_V, P, carBody, wheel, builder, coordinates, player, clamp, SLOT, LOOKS };
})();
