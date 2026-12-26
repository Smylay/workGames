// Runs one look: swaps the materials of the game's own scene, adds the car body, trees, dust, tyre marks and a sun shadow.
//   const show = makeShow(THREE, canvas, hud);  show.look('survey');  show.seek(560);  show.draw();  show.step();
(() => {
  const { COMMON, VARY, GROUND_V, THING_V, P, carBody, wheel, builder, coordinates, player, clamp, SLOT, LOOKS } = window.BASE;
  window.makeShow = (THREE, canvas, hud) => {
    const { Rally } = window;
    const stage = Rally.makeStage(Rally.STAGES.mixed);
    const view = Rally.makeView(THREE, canvas);
    view.calm = true;
    view.show(stage);
    const { scene, eye, renderer } = view;
    const paint = renderer.render.bind(renderer);
    const car = player(Rally).at(0);
    const groups = scene.children.filter((o) => o.isGroup);
    const [world, shell] = groups;
    for (const o of scene.children) if (!o.isGroup && (o.isMesh || o.isPoints)) o.visible = false; // the blockout's shadow, marks and dust
    const plain = { ground: [], posts: [], gates: [], shell: [...shell.children], trees: [] };
    for (const o of world.children) {
      if (o.isInstancedMesh && (o.geometry.attributes.position.count > 24 || o.geometry.attributes.position.count === 0)) plain.trees.push(o);
      else if (o.isInstancedMesh) plain.posts.push(o);
      else if (o.isGroup) plain.gates.push(o);
      else plain.ground.push(o);
    }
    for (const o of plain.ground) { o.old = o.material; coordinates(THREE, stage, o); }
    for (const o of plain.posts) o.old = o.material;
    // the car
    const hubs = plain.shell.filter((o) => o.isGroup);
    const body = new THREE.Mesh(carBody(THREE));
    body.position.y = -Rally.SPEC.cg;
    shell.add(body);
    const wheels = hubs.map((h, i) => {
      const m = new THREE.Mesh(wheel(THREE, car.wheels[i].bz > 0 ? 1 : -1));
      h.children[0].add(m);
      return m;
    });

    const U = {
      uTime: { value: 0 }, uSun: { value: new THREE.Vector3(-0.5, 0.7, 0.35).normalize() }, uCar: { value: new THREE.Vector3() }, uCarQ: { value: new THREE.Vector4() }, uRes: { value: new THREE.Vector2(1, 1) },
      uBrake: { value: 0 }, uShadow: { value: null }, uShadowM: { value: new THREE.Matrix4() }, uF: { value: new THREE.Vector3(1, 0, 0) }, uR: { value: new THREE.Vector3(0, 0, 1) }, uVP: { value: new THREE.Matrix4() }, uPlate: { value: null }, uRub: { value: new THREE.Vector4() }, uSpeed: { value: 0 }, uForce: { value: -1 }, uMoon: { value: new THREE.Vector3(1, 0, 0) },
    };
    const HEAD = 'uniform vec3 uF; uniform vec3 uR; uniform mat4 uVP; uniform sampler2D uPlate; uniform vec4 uRub; uniform float uSpeed; uniform vec3 uMoon; float clearView(){ return smoothstep(4.4,9.5,vZ); }\n';
    const make = (look, vertexShader, main, more = {}) => {
      const { uniforms = {}, ...rest } = more;
      return new THREE.ShaderMaterial({ vertexShader, fragmentShader: COMMON + VARY + HEAD + (look.common || '') + main, uniforms: { ...U, uPart: { value: -1 }, ...uniforms }, extensions: { derivatives: true }, ...rest });
    };

    // the sun's shadow, 130 m round the car
    const shadowRT = new THREE.WebGLRenderTarget(3072, 3072, { depthTexture: new THREE.DepthTexture(3072, 3072, THREE.UnsignedIntType) });
    U.uShadow.value = shadowRT.depthTexture;
    const sunEye = new THREE.OrthographicCamera(-62, 62, 62, -62, 1, 400);
    const flat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });

    // ---------------------------------------------------------------- trees near the recorded drive
    const near = window.DRIVE.frames.filter((_, i) => i % 60 === 0);
    const trees = stage.trees.filter((t) => near.some((q) => Math.hypot(q[0] - t.x, q[2] - t.z) < 260));
    const cold = new Float32Array(trees.map((t) => (stage.styles[stage.owner[Math.round((t.z - stage.minZ) / stage.grid) * stage.gw + Math.round((t.x - stage.minX) / stage.grid)]].verge === 'drift' ? 1 : 0)));
    const put = (mesh, wide) => {
      const m = new THREE.Matrix4();
      trees.forEach((t, j) => mesh.setMatrixAt(j, m.makeScale(t.h * wide, t.h, t.h * wide).setPosition(t.x, t.y - 0.15, t.z)));
      mesh.frustumCulled = false;
    };
    const proxy = new THREE.InstancedMesh(new THREE.ConeGeometry(0.24, 0.9, 8).translate(0, 0.55, 0), flat, trees.length);
    put(proxy, 1);
    scene.add(proxy);

    // ---------------------------------------------------------------- tyre marks
    const MARKS = 1100 * 4;
    const mGeo = new THREE.BufferGeometry();
    const mPos = new Float32Array(MARKS * 12), mA = new Float32Array(MARKS * 16), mK = new Float32Array(MARKS * 4);
    const mIdx = new Uint32Array(MARKS * 6);
    for (let q = 0; q < MARKS; q++) mIdx.set([q * 4, q * 4 + 2, q * 4 + 1, q * 4 + 1, q * 4 + 2, q * 4 + 3], q * 6);
    mGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3)); mGeo.setAttribute('aM', new THREE.BufferAttribute(mA, 4)); mGeo.setAttribute('aK', new THREE.BufferAttribute(mK, 1)); mGeo.setIndex(new THREE.BufferAttribute(mIdx, 1));
    const markMesh = new THREE.Mesh(mGeo);
    markMesh.frustumCulled = false;
    markMesh.renderOrder = 2;
    scene.add(markMesh);
    let mNext = 0;
    const mLast = [null, null, null, null];
    const ROLL = { tarmac: [0, 1], wet: [0.1, 0.7], hardpack: [0.3, 0.9], gravel: [0.5, 1], mud: [0.8, 1], snow: [0.7, 1], ice: [0.2, 0.6], grass: [0.4, 0.8], drift: [0.8, 1] };
    function mark(t) {
      for (const w of car.wheels) {
        const l = mLast[w.i];
        if (!w.down) { mLast[w.i] = null; continue; }
        const id = w.g.surface.a.id;
        const [roll, slip] = ROLL[id];
        const a = Math.max(roll, slip * clamp((w.rub - 0.8) / 4)) * clamp(w.load / 2600, 0.3, 1);
        const now = { x: w.px, y: w.py + 0.03, z: w.pz, a, along: l ? l.along : 0 };
        if (!l) { mLast[w.i] = { ...now, ax: 0, az: 0 }; continue; }
        const dx = now.x - l.x, dz = now.z - l.z, d = Math.hypot(dx, dz);
        if (d < 0.22) continue;
        const nx = (-dz / d) * 0.13, nz = (dx / d) * 0.13;
        now.along = l.along + d;
        if (d < 4) {
          const q = mNext++ % MARKS;
          mPos.set([l.x + (l.ax || nx), l.y, l.z + (l.az || nz), l.x - (l.ax || nx), l.y, l.z - (l.az || nz), now.x + nx, now.y, now.z + nz, now.x - nx, now.y, now.z - nz], q * 12);
          mA.set([1, l.along, l.a, t, -1, l.along, l.a, t, 1, now.along, a, t, -1, now.along, a, t], q * 16);
          mK.fill(id === 'drift' ? 5 : id === 'grass' ? 7 : SLOT[id], q * 4, q * 4 + 4);
        }
        mLast[w.i] = { ...now, ax: nx, az: nz };
      }
    }
    const MARK_V = `attribute vec4 aM; attribute float aK; varying vec4 vM; varying float vK; ${VARY} void main(){ vM=aM; vK=aK; vP=position; vN=vec3(0,1,0); vRoad=vA=vB=vec4(0.); vO=vec3(0.); vPart=0.; vSeed=0.; vUv=vec2(0.); vec4 e=viewMatrix*vec4(position,1.); e.xyz*=.9985; vZ=-e.z; gl_Position=projectionMatrix*e; }`;

    // ---------------------------------------------------------------- dust, snow and stones
    const MAX = 1400;
    const puffs = [];
    let dice = Rally.dice(3);
    const owed = [0, 0, 0, 0];
    function blow(dt) {
      for (const w of car.wheels) {
        const id = w.g.surface.a.id, main = w.g.surface.a;
        if (!w.down || !main.spray) continue;
        const work = clamp((car.speed - 5) / 26) * 0.55 + clamp((w.rub - 1.5) / 9);
        owed[w.i] += dt * work * 40 * clamp(w.load / 3000, 0.2, 1.3);
        while (owed[w.i] >= 1) {
          owed[w.i]--;
          const j = () => dice() - 0.5;
          const back = clamp(w.spin * 0.32 - w.vx, -4, 14);
          const { f, r } = car;
          const vx = car.vx * 0.22 - f[0] * back * 0.35 + r[0] * j() * 1.6, vz = car.vz * 0.22 - f[2] * back * 0.35 + r[2] * j() * 1.6;
          const x = w.px - f[0] * 0.2 + j() * 0.2, z = w.pz - f[2] * 0.2 + j() * 0.2;
          const snow = main.spray === 'snow', mud = main.spray === 'mud';
          const kind = id === 'drift' ? 5 : id === 'grass' ? 4 : SLOT[id];
          if (!mud) puffs.push({ x, y: w.py + 0.2, z, vx, vy: 0.7 + dice() * 1.3, vz, age: 0, life: (snow ? 1 : 1.7) + dice() * 0.8, size: 0.5 + dice() * 0.45, grow: snow ? 1.5 : 2.3, fall: snow ? 0.7 : -0.12, a: 0.45 + work * 0.55, seed: dice(), kind });
          if (dice() < work * 0.9) puffs.push({ x, y: w.py + 0.08, z, vx: vx * 2 + j() * 3, vy: 1.4 + dice() * 2.8, vz: vz * 2 + j() * 3, age: 0, life: 0.8, size: 0.07 + dice() * 0.08, grow: 0, fall: 9.8, a: 1, seed: dice(), kind: kind + 10 });
        }
      }
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i];
        p.age += dt;
        if (p.age > p.life) { puffs.splice(i, 1); continue; }
        const slow = p.fall > 5 ? 1 : Math.exp(-dt * 1.7);
        p.vx *= slow; p.vz *= slow; p.vy = p.vy * slow - p.fall * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      }
      if (puffs.length > MAX) puffs.splice(0, puffs.length - MAX);
    }
    const pGeo = new THREE.InstancedBufferGeometry();
    pGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); pGeo.setIndex([0, 1, 2, 0, 2, 3]);
    const pA = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4), pB = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4), pC = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    pGeo.setAttribute('aP', pA); pGeo.setAttribute('aQ', pB); pGeo.setAttribute('aV', pC);
    const PUFF_V = `attribute vec4 aP; attribute vec4 aQ; attribute vec3 aV; varying vec4 vQ; varying float vSize; varying vec2 vDir; ${VARY}
      void main(){ vQ=aQ; vSize=aP.w; vP=aP.xyz; vN=vec3(0,1,0); vRoad=vA=vB=vec4(0.); vO=vec3(0.); vPart=0.; vSeed=aQ.z; vUv=position.xy; vec4 e=viewMatrix*vec4(aP.xyz,1.); vDir=(viewMatrix*vec4(aV,0.)).xy; float c=cos(aQ.z*6.283),s=sin(aQ.z*6.283); vec2 q=position.xy; 
      e.xy+=q*aP.w; vZ=-e.z; gl_Position=projectionMatrix*e; }`;
    const puffMesh = new THREE.Mesh(pGeo);
    puffMesh.frustumCulled = false;
    puffMesh.renderOrder = 5;
    scene.add(puffMesh);
    function loadPuffs() {
      const e = eye.matrixWorldInverse.elements;
      for (const p of puffs) p.depth = -(e[2] * p.x + e[6] * p.y + e[10] * p.z + e[14]);
      puffs.sort((a, b) => b.depth - a.depth);
      puffs.forEach((p, i) => {
        const t = p.age / p.life;
        pA.array.set([p.x, p.y, p.z, p.size + p.grow * Math.sqrt(t)], i * 4);
        pB.array.set([t, p.a, p.seed, p.kind], i * 4);
        pC.array.set([p.vx, p.vy, p.vz], i * 3);
      });
      pGeo.instanceCount = puffs.length;
      pA.needsUpdate = pB.needsUpdate = pC.needsUpdate = true;
    }

    // ---------------------------------------------------------------- the sky and the last pass
    const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 20));
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    scene.add(sky);
    const SKY_V = `${VARY} void main(){ vP=position; vN=normal; vRoad=vA=vB=vec4(0.); vO=vec3(0.); vPart=0.; vSeed=0.; vUv=uv; vZ=1.; vec4 e=viewMatrix*vec4(position+cameraPosition,1.); gl_Position=projectionMatrix*e; }`;
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    quad.frustumCulled = false;
    const quadScene = new THREE.Scene();
    quadScene.add(quad);
    const quadEye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const POST_V = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
    let full = null;
    const post = (material, target) => {
      quad.material = material;
      renderer.setRenderTarget(target || null);
      paint(quadScene, quadEye);
    };

    // ---------------------------------------------------------------- putting a look on
    let look = null, id = '', mats = null, extra = null, treeMesh = null;
    const plate = (draw) => {
      const c = document.createElement('canvas');
      c.width = c.height = 256;
      draw(c.getContext('2d'));
      const t = new THREE.CanvasTexture(c);
      t.anisotropy = 8;
      return t;
    };
    function dress(name) {
      id = name;
      look = name === 'blockout' ? null : LOOKS[name];
      if (extra) { scene.remove(extra); extra = null; }
      if (treeMesh) { scene.remove(treeMesh); treeMesh = null; }
      const old = !look;
      for (const o of plain.ground) if (old) o.material = o.old;
      for (const o of plain.posts) if (old) o.material = o.old;
      for (const o of plain.shell) if (!o.isGroup) o.visible = old;
      for (const h of hubs) h.children[0].children.forEach((c) => (c.visible = wheels.includes(c) ? !old : old));
      for (const o of plain.trees) { if (old) world.add(o); else world.remove(o); } // the game shows and hides them itself
      body.visible = markMesh.visible = puffMesh.visible = sky.visible = !old;
      for (const o of scene.children) if (!o.isGroup && o !== body && ![markMesh, puffMesh, sky, proxy].includes(o) && (o.isMesh || o.isPoints)) o.visible = old;
      proxy.visible = false;
      hud.className = `hud hud--${name}`;
      if (old) return;
      U.uSun.value.set(...look.sun).normalize();
      U.uMoon.value.set(...(look.moon || look.sun)).normalize();
      if (look.plate) U.uPlate.value = plate(look.plate);
      const out = 'gl_FragColor=vec4(c,1.);';
      mats = {
        ground: make(look, GROUND_V, `${look.ground}\nvoid main(){ vec3 n=normalize(vN); vec3 c=ground(vP,n,shadowAt(vP+n*.05)); ${out} }`),
        thing: make(look, THING_V, `uniform float uPartF;\n${look.thing}\nvoid main(){ vec3 n=normalize(vN); if(!gl_FrontFacing) n=-n; vec3 c=thing(vP,n,floor(vPart+.5),vO,shadowAt(vP+n*.06)); ${out} }`, { side: THREE.DoubleSide }),
        tree: make(look, look.billboard ? THING_V.replace('p=instanceMatrix*p;', 'vec3 at=instanceMatrix[3].xyz; vec2 sc=vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz)); vec3 rt=normalize(vec3(viewMatrix[0][0],0.,viewMatrix[2][0])); p=vec4(at+rt*position.x*sc.x+vec3(0.,position.y*sc.y,0.),1.);').replace('n=normalize(mat3(instanceMatrix)*n);', 'n=vec3(0.,0.,1.);').replace('attribute vec3 aCar;', 'attribute vec3 aCar; attribute float aCold; varying float vCold;').replace('vSeed=0.;', 'vSeed=0.; vCold=aCold;') : THING_V.replace('attribute vec3 aCar;', 'attribute vec3 aCar; attribute float aCold; varying float vCold;').replace('vSeed=0.;', 'vSeed=0.; vCold=aCold;'),
          `varying float vCold;\n${look.tree}\nvoid main(){ vec3 n=normalize(vN); if(!gl_FrontFacing) n=-n; vec4 c=tree(vP,n,vO,vUv,vSeed,vCold,shadowAt(vP+n*.35)); if(c.a<.5) discard; gl_FragColor=vec4(c.rgb,1.); }`, { side: THREE.DoubleSide }),
        sky: make(look, SKY_V, `${look.sky}\nvoid main(){ vec3 c=sky(normalize(vP)); ${out} }`, { side: THREE.BackSide, depthWrite: false, depthTest: false }),
        mark: make(look, MARK_V, `varying vec4 vM; varying float vK;\n${look.mark}\nvoid main(){ vec4 c=mark(vM.x,vM.y,vM.z,uTime-vM.w,vK,vP); if(c.a<.01) discard; gl_FragColor=c; }`, { transparent: true, depthWrite: false, side: THREE.DoubleSide }),
        puff: make(look, PUFF_V, `varying vec4 vQ; varying float vSize; varying vec2 vDir;\n${look.puff}\nvoid main(){ vec4 c=puff(vUv,vQ.x,vQ.y,vQ.z,vQ.w,vP); if(c.a<.01) discard; gl_FragColor=c; }`, { transparent: true, depthWrite: false }),
      };
      const part = (n) => { const m = mats.thing.clone(); m.uniforms = { ...mats.thing.uniforms, uPart: { value: n } }; return m; };
      for (const o of plain.ground) o.material = mats.ground;
      body.material = mats.thing;
      for (const w of wheels) w.material = mats.thing;
      plain.posts.forEach((o, i) => (o.material = part(10 + i)));
      for (const g of plain.gates) g.children.forEach((m, i) => (m.material = part(i === 2 ? 14 : 13)));
      const geo = look.treeShape ? look.treeShape(THREE, builder) : new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
      if (!geo.attributes.aCar) geo.setAttribute('aCar', geo.attributes.position);
      if (!geo.attributes.aPart) geo.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count), 1));
      geo.setAttribute('aCold', new THREE.InstancedBufferAttribute(cold, 1));
      treeMesh = new THREE.InstancedMesh(geo, mats.tree, trees.length);
      put(treeMesh, look.treeWide || 1);
      scene.add(treeMesh);
      markMesh.material = mats.mark;
      puffMesh.material = mats.puff;
      sky.material = mats.sky;
      if (look.setup) { extra = look.setup({ THREE, stage, scene, U, make: (v, f, m) => make(look, v, f, m) }); scene.add(extra); }
      mats.post = look.post && new THREE.ShaderMaterial({ vertexShader: POST_V, fragmentShader: `${COMMON}${HEAD.replace(/float clearView.*$/m, '')}varying vec2 vUv;  uniform sampler2D tColour; uniform sampler2D tDepth;${look.common || ''}${look.post} void main(){ gl_FragColor=vec4(post(vUv),1.); }`, uniforms: { ...U, tColour: { value: null }, tDepth: { value: null } }, extensions: { derivatives: true }, depthTest: false, depthWrite: false });
    }

    let bare = false;
    let photo = null; // a camera of its own, for pictures: { side, up, along, look }
    renderer.render = () => {
      if (photo) {
        const { x, y, z, f } = car;
        const l = Math.hypot(f[0], f[2]);
        const [fx, fz] = [f[0] / l, f[2] / l];
        eye.position.set(x + fx * photo.along - fz * photo.side, 0, z + fz * photo.along + fx * photo.side);
        eye.position.y = Math.max(y + photo.up, stage.shapeAt(stage.nearest(eye.position.x, eye.position.z), eye.position.x, eye.position.z) + 0.35);
        eye.lookAt(x + fx * (photo.lookAlong || 0), y + (photo.lookUp || 0.1), z + fz * (photo.lookAlong || 0));
        eye.fov = photo.fov || 38;
        eye.updateProjectionMatrix();
      }
      eye.updateMatrixWorld();
      if (!look) { proxy.visible = false; renderer.setRenderTarget(null); paint(scene, eye); return; }
      const size = renderer.getDrawingBufferSize(new THREE.Vector2());
      U.uRes.value.copy(size);
      U.uCar.value.set(car.x, car.y, car.z);
      U.uF.value.set(...car.f);
      U.uR.value.set(...car.r);
      U.uBrake.value += (clamp(car.brake * 1.6) - U.uBrake.value) * 0.5;
      U.uSpeed.value = car.speed;
      U.uRub.value.set(...car.wheels.map((w) => w.rub));
      U.uVP.value.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
      U.uSun.value.set(...((photo && look.photoSun) || look.sun)).normalize();
      loadPuffs();
      if (bare) { shell.position.y -= 500; shell.updateMatrixWorld(true); }
      // the shadow
      const s = U.uSun.value, ahead = 34;
      const c = new THREE.Vector3(car.x + car.f[0] * ahead, car.y, car.z + car.f[2] * ahead);
      if (photo) c.set(car.x - car.f[0] * 20, car.y, car.z - car.f[2] * 20);
      sunEye.position.copy(c).addScaledVector(s, 170);
      sunEye.lookAt(c);
      sunEye.updateMatrixWorld();
      U.uShadowM.value.multiplyMatrices(sunEye.projectionMatrix, sunEye.matrixWorldInverse);
      const hide = [sky, puffMesh, markMesh, treeMesh, extra].filter(Boolean);
      hide.forEach((o) => (o.visible = false));
      proxy.visible = true;
      scene.overrideMaterial = flat;
      const bg = scene.background;
      scene.background = null;
      renderer.setRenderTarget(shadowRT);
      renderer.clear();
      U.uShadow.value = null;
      paint(scene, sunEye);
      U.uShadow.value = shadowRT.depthTexture;
      scene.overrideMaterial = null;
      proxy.visible = false;
      hide.forEach((o) => (o.visible = true));
      if (bare) puffMesh.visible = markMesh.visible = false;

      if (look.compose) look.compose({ THREE, scene, eye, renderer, paint, post, size, U, mats, meshes: { ground: plain.ground, things: [body, ...wheels, ...plain.posts, ...plain.gates.flatMap((g) => g.children)], tree: treeMesh, sky, puff: puffMesh, mark: markMesh }, make: (v, f, m) => make(look, v, f, m), COMMON, POST_V, THING_V, GROUND_V });
      else if (mats.post) {
        if (!full || full.width !== size.x || full.height !== size.y) {
          if (full) full.dispose();
          full = new THREE.WebGLRenderTarget(size.x, size.y, { samples: 4, type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(size.x, size.y, THREE.UnsignedIntType) });
        }
        renderer.setRenderTarget(full);
        paint(scene, eye);
        mats.post.uniforms.tColour.value = full.texture;
        mats.post.uniforms.tDepth.value = full.depthTexture;
        post(mats.post);
      } else { renderer.setRenderTarget(null); paint(scene, eye); }
      scene.background = bg;
    };

    // ---------------------------------------------------------------- time
    let n = 0;
    const DT = 1 / 60;
    function advance(draw = true) {
      n = n >= car.frames - 1 ? 0 : n + 1;
      if (n === 0) seek(1);
      car.at(n);
      U.uTime.value = n * DT;
      mark(n * DT);
      blow(DT);
      if (draw) view.frame(DT, car);
    }
    function clear() {
      mPos.fill(0); mA.fill(0); mLast.fill(null); mNext = 0; puffs.length = 0; owed.fill(0); dice = Rally.dice(3);
    }
    function seek(to) {
      clear();
      n = Math.max(0, to - 420);
      const keep = renderer.render;
      renderer.render = () => {};
      view.cut = true;
      while (n < to) { advance(false); view.frame(DT, car); }
      renderer.render = keep;
      for (const a of ['position', 'aM', 'aK']) mGeo.attributes[a].needsUpdate = true;
    }
    const next = () => {
      const { s } = stage.locate(car.x, car.z);
      const q = stage.notes.find((k) => k.s > s + 4);
      return q ? { ...q, away: Math.max(0, Math.round((q.s - s) / 10) * 10) } : null;
    };
    function board() {
      const q = next();
      const v = { speed: Math.round(car.speed * 3.6), gear: car.gear < 1 ? 'N' : car.gear, time: (() => { const t = window.DRIVE.from + n / 60; return `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`; })(), note: q ? (q.type === 'crest' ? 'Crest' : `${q.hairpin ? 'Hairpin' : q.grade} ${q.dir > 0 ? 'left' : 'right'}`) : '', away: q ? q.away : '' };
      hud.innerHTML = `<div class="hud__note" data-dir="${q && q.dir > 0 ? 'l' : 'r'}"><b>${v.note}</b><i>${v.away} m</i></div><div class="hud__time">${v.time}</div><div class="hud__speed"><b>${v.speed}</b><i>km/h</i><em>${v.gear}</em></div>`;
      const f = hud.querySelector('.hud__speed');
      f.style.setProperty('--rev', clamp((car.rpm - 1000) / 6400).toFixed(3));
    }
    return {
      car, stage, view, U, dress, seek, get frame() { return n; }, set photo(v) { photo = v; view.cut = true; hud.hidden = !!v; },
      set bare(v) { bare = v; }, // only the ground, for the table of surfaces
      draw() { for (const a of ['position', 'aM', 'aK']) mGeo.attributes[a].needsUpdate = true; car.at(n); view.frame(0, car); board(); },
      step() { advance(); for (const a of ['position', 'aM', 'aK']) mGeo.attributes[a].needsUpdate = true; board(); },
    };
  };
})();
