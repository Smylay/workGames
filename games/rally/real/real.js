// Rally: the real picture. Real materials, light, shadows, air and a lens, in five kinds of weather (looks.js).
//
//   const skin = Rally.makeReal(THREE, view);   throws where the graphics are too old (it needs WebGL 2)
//   await skin.ready;                           pictures and ground, from the art- files (ART2)
//   skin.dress('rain');  skin.livery('works');  skin.level = 'light';
//   view.wear(skin);                            from here on draw.js calls the rest: show, paint, move, render
//
// draw.js still builds the land, the road, the posts and the gates, and holds the cameras: this file gives them other
// materials, puts another car on the same wheels, and draws the scene in its own way:
//
//   1 two shadow maps, one round the car and one of the road ahead (everything that throws a shadow is in layer 1)
//   2 the scene, in light and not in colours. Its alpha says what moves past: 0 is the car, which stays sharp
//   3 glow, beams of sun, the lamps in damp air: small pictures made from the big one
//   4 movement, lens and film, onto the screen
//
// wood.js has the trees and the grass, spray.js the tracks and the dust, shaders.js every shader.
// The art comes from dev/art/rally/ (kit.py says how).
(() => {
  const Rally = (globalThis.Rally = globalThis.Rally || {});
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  // ratio: most pixels for one of the page. samples: for smooth edges. far: the map of the road ahead is drawn once in so many frames
  const LEVELS = {
    full: { ratio: 1.25, samples: 4, shadow: 2048, far: 1, plants: 1, extras: true },
    light: { ratio: 1, samples: 2, shadow: 1024, far: 4, plants: 0.55, extras: false },
  };
  // Where a surface stands in the weights of the ground shader. Grass is what is missing from their sum.
  const SLOT = { tarmac: 0, wet: 1, hardpack: 2, gravel: 3, mud: 4, snow: 5, ice: 6 };

  const picture = (src) =>
    new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('a picture did not load'));
      i.src = src;
    });
  const bytes = (text, Type) => {
    const b = atob(text);
    const u = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
    return new Type(u.buffer);
  };

  function makeReal(THREE, view) {
    const { scene, eye, renderer, shell, spins } = view;
    const G = Rally.GLSL;
    const ART = window.ART2;
    if (!renderer.capabilities.isWebGL2 || !renderer.extensions.has('EXT_color_buffer_float')) throw new Error('this needs WebGL 2 with float pictures');

    // ---------------------------------------------------------------- what all shaders share
    const U = {};
    for (const name of ['uTime', 'uBrake', 'uSpeed', 'uLamps', 'uWet', 'uRain', 'uAir', 'uAirH', 'uAirG', 'uAirD']) U[name] = { value: 0 };
    for (const name of ['uSun', 'uSunC', 'uCar', 'uF', 'uR', 'uUp', 'uGroundC', 'uDust', 'uRimC', 'uDirt']) U[name] = { value: new THREE.Vector3(0, 1, 0) };
    for (const name of ['uShN', 'uShF', 'uPano', 'uLivery', 'uTreeC', 'uTreeS', 'uBrushC', 'uBrushS', 'uSmoke', 'uGA', 'uGB']) U[name] = { value: null };
    U.uMud = { value: 1 };
    U.uRes = { value: new THREE.Vector2(1, 1) };
    U.uSH = { value: Array.from({ length: 9 }, () => new THREE.Vector3()) };
    U.uShNM = { value: new THREE.Matrix4() };
    U.uShFM = { value: new THREE.Matrix4() };
    const made = [];
    const keep = (o) => (made.push(o), o);
    /** A material with the shared uniforms, light and air. */
    const make = (vertex, fragment, { uniforms, ...more } = {}) =>
      keep(new THREE.ShaderMaterial({ vertexShader: G.COMMON + G.VARY + vertex, fragmentShader: `#define FRAG\n${G.COMMON}${G.VARY}${fragment}`, uniforms: { ...U, ...uniforms }, ...more }));

    // ---------------------------------------------------------------- one full picture
    const sheet = new THREE.Mesh(keep(new THREE.PlaneGeometry(2, 2)));
    sheet.frustumCulled = false;
    const sheetScene = new THREE.Scene();
    const sheetEye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    sheetScene.add(sheet);
    function pass(material, target) {
      sheet.material = material;
      renderer.setRenderTarget(target || null);
      renderer.render(sheetScene, sheetEye);
    }
    const flat = (fragment, uniforms = {}) =>
      keep(new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: `#define FRAG\n${G.COMMON} varying vec2 vUv;\n${fragment}`, uniforms: { ...U, ...uniforms }, depthTest: false, depthWrite: false }));
    const target = (w, h, more = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, ...more });
    const MIPS = { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter };

    // ---------------------------------------------------------------- the sky
    const sky = keep(target(2048, 1024, { ...MIPS, wrapS: THREE.RepeatWrapping }));
    const small = keep(new THREE.WebGLRenderTarget(64, 32, { type: THREE.FloatType, depthBuffer: false }));
    U.uPano.value = sky.texture;
    const shrink = flat('uniform sampler2D tIn; void main(){ gl_FragColor=vec4(textureLod(tIn,vUv,5.).rgb,1.); }', { tIn: { value: sky.texture } });
    const skies = {}; // the shader of each look, kept once made
    function bakeSky(id, look) {
      const V = (a) => ({ value: new THREE.Vector3(...a) });
      U.uGroundC.value.set(...look.floorC);
      skies[id] ||= flat(`uniform float uRidgeA; ${look.sky}\nvec3 skyFrom0(){ return airlight(vec3(0.,1.,0.))*.9; }\n${G.SKY}`, {
        uCloud: { value: new THREE.Vector4(...look.cloud) }, uCloudC: V(look.cloudC), uCloudD: V(look.cloudD), uHaze: V(look.haze), uRidge: { value: look.ridge ?? 1 }, uRidgeA: { value: look.ridgeAir ?? 1 },
      });
      pass(skies[id], sky);
      pass(shrink, small);
      // The light it gives from every side, as nine numbers for each colour (spherical harmonics).
      const px = new Float32Array(64 * 32 * 4);
      renderer.readRenderTargetPixels(small, 0, 0, 64, 32, px);
      const K = [0.282095, 0.488603, 0.488603, 0.488603, 1.092548, 1.092548, 0.315392, 1.092548, 0.546274];
      const A = [1, 2 / 3, 2 / 3, 2 / 3, 0.25, 0.25, 0.25, 0.25, 0.25]; // already divided by pi
      const sum = Array.from({ length: 9 }, () => [0, 0, 0]);
      for (let j = 0; j < 32; j++) {
        for (let i = 0; i < 64; i++) {
          const t = ((j + 0.5) / 32) * Math.PI;
          const p = ((i + 0.5) / 64 - 0.5) * 2 * Math.PI;
          const w = Math.sin(t) * (Math.PI / 32) * ((2 * Math.PI) / 64);
          const x = Math.cos(p) * Math.sin(t);
          const y = Math.cos(t);
          const z = Math.sin(p) * Math.sin(t);
          const Y = [1, y, z, x, x * y, y * z, 3 * z * z - 1, x * z, x * x - y * y];
          for (let k = 0; k < 9; k++) for (let c = 0; c < 3; c++) sum[k][c] += px[(j * 64 + i) * 4 + c] * Y[k] * K[k] * K[k] * w * A[k];
        }
      }
      sum.forEach((v, k) => U.uSH.value[k].set(...v));
    }
    const dome = new THREE.Mesh(keep(new THREE.SphereGeometry(300, 32, 20)), make(G.DOME_V, G.DOME_F, { side: THREE.BackSide, depthWrite: false, depthTest: false }));
    dome.frustumCulled = false;
    dome.renderOrder = -10;

    // ---------------------------------------------------------------- the car
    function shape({ n, p, s, m, o, i }) {
      const g = keep(new THREE.BufferGeometry());
      const kind = bytes(m, Uint8Array);
      const open = bytes(o, Uint8Array);
      const both = new Float32Array(n * 2);
      for (let v = 0; v < n; v++) both.set([kind[v], open[v] / 255], v * 2);
      g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(bytes(p, Int16Array), (v) => v / 8000), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(bytes(s, Int8Array), (v) => v / 127), 3));
      g.setAttribute('aK', new THREE.BufferAttribute(both, 2));
      g.setIndex(new THREE.BufferAttribute(bytes(i, Uint16Array), 1));
      return g;
    }
    const both = THREE.DoubleSide;
    const dark = keep(new THREE.MeshBasicMaterial({ side: both }));
    /** The same thing again, for the shadow maps only. */
    function caster(mesh) {
      const c = mesh.isInstancedMesh ? new THREE.InstancedMesh(mesh.geometry, dark, mesh.count) : new THREE.Mesh(mesh.geometry, dark);
      if (mesh.isInstancedMesh) c.instanceMatrix = mesh.instanceMatrix;
      c.position.copy(mesh.position);
      c.rotation.copy(mesh.rotation);
      c.frustumCulled = mesh.frustumCulled;
      c.layers.set(1);
      return c;
    }
    const paint = { uniforms: { uWheel: { value: 0 } }, side: both };
    const body = new THREE.Mesh(shape(ART.car.body), make(G.CAR_V, G.CAR_F, paint));
    const glass = new THREE.Mesh(
      shape(ART.car.glass),
      make(G.CAR_V, G.GLASS_F, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, side: both, depthWrite: false }),
    );
    body.position.y = glass.position.y = -Rally.SPEC.cg;
    glass.renderOrder = 3;
    const carParts = [body, glass, caster(body)];
    const rim = shape(ART.car.wheel);
    const rimPaint = make(G.CAR_V, G.CAR_F, { ...paint, uniforms: { uWheel: { value: 1 } } });
    const wheelParts = spins.map((_, i) => {
      const m = new THREE.Mesh(rim, rimPaint);
      if (i % 2) m.rotation.y = Math.PI; // the face of the wheel looks to the left as it was made; odd wheels are on the right
      return [m, caster(m)];
    });
    const paper = document.createElement('canvas');
    paper.width = 2048;
    paper.height = 3072;
    const coat = keep(new THREE.CanvasTexture(paper));
    Object.assign(coat, { flipY: false, anisotropy: 8, ...MIPS });
    U.uLivery.value = coat;

    // ---------------------------------------------------------------- the land, its posts, what grows on it
    const ground = make(G.GROUND_V, G.GROUND_F);
    const kinds = {};
    const post = (kind) => (kinds[kind] ||= make(G.POST_V, G.POST_F, { uniforms: { uKind: { value: kind } } }));
    const wood = Rally.makeWood(THREE, { make, U, scene });
    const smoke = keep(target(1024, 1024, { type: THREE.UnsignedByteType, ...MIPS }));
    pass(flat(G.SMOKE_F), smoke);
    U.uSmoke.value = smoke.texture;
    const spray = Rally.makeSpray(THREE, { make, scene, uniforms: U });
    let stage = null;
    let cold = new Float32Array(1); // how snowy the land is beside each metre of road

    /**
     * What the ground shader wants to know at every point of a mesh: where it is on the road (aRoad: metres from the middle,
     * half the width, height of what is built in) and what the road is made of there (aA, aB: a weight for each SLOT).
     */
    function survey({ points, mesh }) {
      stage = view.stage;
      const n = points.length / 3;
      const road = new Float32Array(n * 3);
      for (let v = 0; v < n; v++) {
        const x = points[v * 3 + 1];
        const z = points[v * 3 + 2];
        let away;
        let half;
        let fine = 0;
        const p = stage.pads.find((q) => Math.hypot(x - q.x, z - q.z) < q.r + 25);
        const q = stage.locate(x, z);
        if (p) [away, half] = [Math.hypot(x - p.x, z - p.z), p.r];
        else if (q.i >= 0) {
          half = stage.half[q.i];
          away = Math.max(Math.abs(q.d), q.over > 0 ? half + q.over - 1 : 0);
          if (stage.within[q.i] >= 0 && away < half + 1) fine = stage.fineAt(q.i, x, z);
        } else {
          const g = gridAt(x, z);
          away = stage.away[g];
          half = stage.half[stage.owner[g]];
        }
        road.set([away, half, fine], v * 3);
      }
      mesh.geometry.setAttribute('aRoad', new THREE.BufferAttribute(road, 3));
      mesh.geometry.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(n * 4), 4));
      mesh.geometry.setAttribute('aB', new THREE.BufferAttribute(new Float32Array(n * 4), 4));
    }
    const gridAt = (x, z) => clamp(Math.round((z - stage.minZ) / stage.grid), 0, stage.gh - 1) * stage.gw + clamp(Math.round((x - stage.minX) / stage.grid), 0, stage.gw - 1);
    function weigh({ points, mesh }) {
      const { aA, aB } = mesh.geometry.attributes;
      const n = points.length / 3;
      aA.array.fill(0);
      aB.array.fill(0);
      const add = (v, id, w) => {
        const slot = SLOT[id];
        if (slot < 4) aA.array[v * 4 + slot] += w;
        else if (slot < 7) aB.array[v * 4 + slot - 4] += w;
      };
      for (let v = 0; v < n; v++) {
        const x = points[v * 3 + 1];
        const z = points[v * 3 + 2];
        const near = points[v * 3];
        const i = near >= 0 ? near : stage.owner[gridAt(x, z)];
        const { a, b, t } = stage.madeOf(near, x, z);
        add(v, a.id, 1 - t);
        if (t > 0) add(v, b.id, t);
        aB.array[v * 4 + 3] = cold[i];
      }
      aA.needsUpdate = aB.needsUpdate = true;
    }

    // ---------------------------------------------------------------- shadows
    let level = LEVELS.full;
    const mapOf = (n) => new THREE.WebGLRenderTarget(n, n, { depthTexture: new THREE.DepthTexture(n, n, THREE.UnsignedIntType) });
    let maps = null; // near, far
    const lamps = [new THREE.OrthographicCamera(-9, 9, 9, -9, 1, 260), new THREE.OrthographicCamera(-85, 85, 85, -85, 1, 520)];
    for (const lamp of lamps) lamp.layers.set(1);
    let round = 0;
    const centre = new THREE.Vector3();
    const side = new THREE.Vector3();
    const up = new THREE.Vector3();
    function shadows(car, x, y, z, all) {
      if (!maps || maps[0].width !== level.shadow) {
        if (maps) maps.forEach(dropTarget);
        maps = [mapOf(level.shadow), mapOf(level.shadow)];
        all = true;
      }
      const sun = U.uSun.value;
      U.uShN.value = U.uShF.value = null; // a map cannot be read while it is being drawn
      for (const [k, ahead, back, wide, matrix] of [[0, 3, 60, 18, U.uShNM], [1, 52, 260, 170, U.uShFM]]) {
        if (k && !all && round++ % level.far) continue;
        const lamp = lamps[k];
        centre.set(x + car.f[0] * ahead, y, z + car.f[2] * ahead);
        lamp.position.copy(centre).addScaledVector(sun, back);
        lamp.lookAt(centre);
        lamp.updateMatrixWorld();
        // In whole points of the map, so that the edges of shadows do not crawl while the car moves.
        const step = wide / level.shadow;
        side.setFromMatrixColumn(lamp.matrixWorld, 0);
        up.setFromMatrixColumn(lamp.matrixWorld, 1);
        const a = lamp.position.dot(side);
        const b = lamp.position.dot(up);
        lamp.position.addScaledVector(side, Math.round(a / step) * step - a).addScaledVector(up, Math.round(b / step) * step - b);
        lamp.updateMatrixWorld();
        matrix.value.multiplyMatrices(lamp.projectionMatrix, lamp.matrixWorldInverse);
        renderer.setRenderTarget(maps[k]);
        renderer.clear();
        renderer.render(scene, lamp);
      }
      U.uShN.value = maps[0].depthTexture;
      U.uShF.value = maps[1].depthTexture;
    }

    // ---------------------------------------------------------------- glow, beams, lens and film
    const dropTarget = (t) => {
      if (t.depthTexture) t.depthTexture.dispose();
      t.dispose();
    };
    let R = null;
    function targets(w, h) {
      if (R && R.w === w && R.h === h && R.samples === level.samples) return;
      if (R) [R.full, R.rays, ...R.beams, ...R.glow.flat()].forEach(dropTarget);
      const part = (k) => target(Math.max(2, Math.round(w / k)), Math.max(2, Math.round(h / k)));
      R = {
        w, h, samples: level.samples,
        full: new THREE.WebGLRenderTarget(w, h, { samples: level.samples, type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) }),
        glow: [4, 8, 16, 40].map((k) => [part(k), part(k)]),
        rays: part(4),
        beams: [part(4), part(4)],
      };
    }
    const from = () => ({ tIn: { value: null }, uPx: { value: new THREE.Vector2() } });
    const down = flat(G.DOWN_F, { ...from(), uFirst: { value: 0 } });
    const blur = flat(G.BLUR_F, from());
    const rays = flat(G.RAYS_F, { tIn: { value: null }, tDepth: { value: null }, uSpot: { value: new THREE.Vector2(0.5, 0.5) } });
    const beams = flat(G.BEAMS_F, { tDepth: { value: null }, uInv: { value: new THREE.Matrix4() }, uBeam: { value: 0 } });
    const lens = Object.fromEntries(['tIn', 'tDepth', 'tB0', 'tB1', 'tB2', 'tB3', 'tRays', 'tBeams'].map((name) => [name, { value: null }]));
    Object.assign(lens, { uInv: { value: new THREE.Matrix4() }, uWas: { value: new THREE.Matrix4() } });
    for (const name of ['uExposure', 'uBloom', 'uRays', 'uShutter']) lens[name] = { value: 0 };
    const films = {};
    function smear(input, to, x, y) {
      blur.uniforms.tIn.value = input.texture;
      blur.uniforms.uPx.value.set(x / input.width, y / input.height);
      pass(blur, to);
    }
    const black = keep(target(2, 2));
    let warm = false;

    // ---------------------------------------------------------------- putting it on
    let look = null;
    let film = null;
    let weather = '';
    function dress(id) {
      if (id === weather || !Rally.LOOKS[id]) return;
      weather = id;
      look = Rally.LOOKS[id];
      U.uSun.value.set(...look.sun).normalize();
      U.uSunC.value.set(...look.sunC);
      U.uLamps.value = look.lamps || 0;
      U.uWet.value = look.wet || 0;
      U.uRain.value = look.rain || 0;
      [U.uAir.value, U.uAirH.value] = look.air;
      U.uAirD.value = look.clear || 0;
      U.uDust.value.set(...look.dust);
      U.uDirt.value.set(...(look.dirt || [0.21, 0.155, 0.105]));
      U.uMud.value = look.mud;
      spray.thick = look.thick ?? 1;
      beams.uniforms.uBeam.value = look.beam || 0;
      bakeSky(id, look);
      film = films[id] ||= flat(`${G.FINAL}\n${look.lens || 'vec2 lens(vec2 u){ return u; }'}\n${look.grade}\n${G.LAST}`, lens);
      lens.uBloom.value = look.bloom;
      lens.uShutter.value = view.calm ? 0 : look.shutter;
      round = 0;
    }
    function livery(id) {
      const q = Rally.PAINTS[id];
      Rally.livery(paper.getContext('2d'), q);
      coat.needsUpdate = true;
      U.uRimC.value.set(...q.rim);
    }

    const sun = new THREE.Vector3();
    const was = new THREE.Matrix4();
    const through = new THREE.Matrix4();
    const size = new THREE.Vector2();
    function render(dt, car, x, y, z, cut) {
      if (!look || !stage) return;
      eye.updateMatrixWorld();
      renderer.getDrawingBufferSize(size);
      targets(size.x, size.y);
      U.uTime.value += dt;
      U.uRes.value.copy(size);
      U.uCar.value.set(x, y, z);
      U.uF.value.set(...car.f);
      U.uR.value.set(...car.r);
      U.uUp.value.set(...car.u);
      U.uSpeed.value = car.speed;
      U.uAirG.value = y - 0.5 + (look.air[2] || 0);
      U.uBrake.value += (clamp(car.brake * 1.6) - U.uBrake.value) * (dt > 0 ? 1 - Math.exp(-dt * 40) : 1);
      const m = eye.matrixWorld.elements;
      wood.frame(eye, { reach: look.reach || 420, plants: level.plants, all: cut });
      spray.load(eye);

      const { autoClear } = renderer;
      renderer.autoClear = false;
      scene.updateMatrixWorld();
      scene.matrixWorldAutoUpdate = false;
      shadows(car, x, y, z, cut || dt === 0);
      renderer.setRenderTarget(R.full);
      renderer.clear();
      renderer.render(scene, eye);
      scene.matrixWorldAutoUpdate = true;

      let input = R.full;
      R.glow.forEach(([a, b], i) => {
        down.uniforms.tIn.value = input.texture;
        down.uniforms.uPx.value.set(0.6 / input.width, 0.6 / input.height);
        down.uniforms.uFirst.value = i ? 0 : 1;
        pass(down, a);
        smear(a, b, 1, 0);
        smear(b, a, 0, 1);
        lens[`tB${i}`].value = a.texture;
        input = a;
      });
      through.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
      lens.uInv.value.copy(through).invert();
      // the sun, when it is in the picture or near its edge
      sun.copy(U.uSun.value);
      const front = -(sun.x * m[8] + sun.y * m[9] + sun.z * m[10]) > 0;
      sun.multiplyScalar(500).add(eye.position).project(eye);
      lens.uRays.value = front && level.extras ? (look.rays || 0) * clamp(1.6 - Math.max(Math.abs(sun.x), Math.abs(sun.y)) * 0.7) : 0;
      lens.tRays.value = black.texture;
      if (lens.uRays.value > 0) {
        rays.uniforms.tIn.value = R.full.texture;
        rays.uniforms.tDepth.value = R.full.depthTexture;
        rays.uniforms.uSpot.value.set(sun.x * 0.5 + 0.5, sun.y * 0.5 + 0.5);
        pass(rays, R.rays);
        lens.tRays.value = R.rays.texture;
      }
      lens.tBeams.value = black.texture;
      if (look.beam && level.extras) {
        beams.uniforms.uInv.value.copy(lens.uInv.value);
        beams.uniforms.tDepth.value = R.full.depthTexture;
        sheetEye.position.copy(eye.position); // this shader asks where the camera is
        pass(beams, R.beams[0]);
        smear(R.beams[0], R.beams[1], 1, 0);
        smear(R.beams[1], R.beams[0], 0, 1);
        lens.tBeams.value = R.beams[0].texture;
      }
      // the eye narrows on snow
      let white = 0;
      for (let i = 0; i < 6; i++) white += cold[stage.owner[gridAt(x + car.f[0] * i * 11, z + car.f[2] * i * 11)]] / 6;
      lens.uExposure.value = look.exposure * (1 + ((look.onSnow ?? 1) - 1) * white);
      // where the camera was a sixtieth of a second ago, whatever the pace of the pictures
      was.copy(eye.matrixWorld);
      was.elements[12] -= car.vx / 60;
      was.elements[13] -= car.vy / 60;
      was.elements[14] -= car.vz / 60;
      lens.uWas.value.multiplyMatrices(eye.projectionMatrix, was.invert());
      lens.tIn.value = R.full.texture;
      lens.tDepth.value = R.full.depthTexture;
      pass(film, null);
      renderer.autoClear = autoClear;
    }

    // ---------------------------------------------------------------- pictures and ground
    const ready = (async () => {
      const load = async (src) => keep(Object.assign(new THREE.Texture(await picture(src)), { flipY: false, anisotropy: 8, ...MIPS, needsUpdate: true }));
      [U.uTreeC.value, U.uTreeS.value, U.uBrushC.value, U.uBrushS.value] = await Promise.all([ART.trees.colour, ART.trees.shape, ART.brush.colour, ART.brush.shape].map(load));
      // Eight kinds of ground in two stacks: colour with height, and slope.
      const N = 1024;
      const L = ART.ground.length;
      const colour = new Uint8Array(N * N * 4 * L);
      const slope = new Uint8Array(N * N * 2 * L);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = N;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      const read = (image) => {
        g.drawImage(image, 0, 0);
        return g.getImageData(0, 0, N, N).data;
      };
      for (let k = 0; k < L; k++) {
        const [p, q] = await Promise.all([picture(ART.ground[k].colour), picture(ART.ground[k].shape)]);
        const a = read(p);
        const b = read(q);
        for (let i = 0, o = k * N * N; i < N * N; i++, o++) {
          colour[o * 4] = a[i * 4];
          colour[o * 4 + 1] = a[i * 4 + 1];
          colour[o * 4 + 2] = a[i * 4 + 2];
          colour[o * 4 + 3] = b[i * 4 + 2];
          slope[o * 2] = b[i * 4];
          slope[o * 2 + 1] = b[i * 4 + 1];
        }
      }
      for (const [name, data, format] of [['uGA', colour, THREE.RGBAFormat], ['uGB', slope, THREE.RGFormat]]) {
        const t = keep(new THREE.DataArrayTexture(data, N, N, L));
        Object.assign(t, { format, type: THREE.UnsignedByteType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, anisotropy: 8, ...MIPS, needsUpdate: true });
        U[name].value = t;
      }
    })();

    return {
      ready, dress, livery, render, ground, post, survey, wood, spray,
      get weather() {
        return weather;
      },
      get level() {
        return Object.keys(LEVELS).find((id) => LEVELS[id] === level);
      },
      set level(id) {
        level = LEVELS[id] || LEVELS.full;
      },
      get ratio() {
        return level.ratio;
      },
      /** True when the graphics driver refused one of the shaders, which is only known after drawing with it. */
      get broken() {
        return renderer.info.programs.some((p) => p.diagnostics && !p.diagnostics.runnable);
      },
      /** On (true) or off the scene. */
      wear(on) {
        const put = (group, parts) => (on ? group.add(...parts) : group.remove(...parts));
        put(scene, [dome]);
        put(shell, carParts);
        spins.forEach((g, i) => put(g, wheelParts[i]));
        if (!on) wood.show(null);
      },
      /** A road has been built, and survey was called for each piece of it. solid: the posts and gates, for their shadows. */
      show(next, solid) {
        stage = next;
        for (const mesh of solid) mesh.parent.add(caster(mesh));
        wood.show(stage);
        spray.clear();
        if (warm) return;
        // Shaders are made now and not in the first corner, where that would stop the picture for a moment.
        warm = true;
        renderer.setRenderTarget(black);
        renderer.compile(scene, eye);
        for (sheet.material of [rays, beams]) renderer.compile(sheetScene, sheetEye);
        renderer.setRenderTarget(null);
      },
      /** The road is made of something else, or was just built. */
      paint(sheets) {
        const { n, closed, styles, override } = stage;
        cold = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          for (let j = -14; j <= 14; j += 2) {
            const k = closed ? (i + j + n) % n : clamp(i + j, 0, n - 1);
            cold[i] += (override ? override === 'snow' || override === 'ice' : styles[k].verge === 'drift') ? 1 / 15 : 0;
          }
        }
        sheets.forEach(weigh);
        wood.chill(cold);
        spray.clear();
      },
      move: (dt, car) => spray.frame(dt, car),
      close() {
        if (maps) maps.forEach(dropTarget);
        if (R) [R.full, R.rays, ...R.beams, ...R.glow.flat()].forEach(dropTarget);
        wood.close();
        spray.close();
        for (const o of made) o.dispose();
      },
    };
  }

  Object.assign(Rally, { makeReal, LEVELS });
})();
