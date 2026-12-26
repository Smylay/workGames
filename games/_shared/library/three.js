// The asset library: from shapes.js meshes and textures.js pictures to three.js (r149, games/_shared/vendor/three.min.js).
// Needs core.js and shapes.js, and THREE passed in. Runs in Node too, with three.min.js required there.
//
//   const mat = L.three.material(THREE);                       // one material, colours from the corners
//   scene.add(L.three.object(THREE, L.props.car(), mat));      // a Group; its moving parts are in userData.parts
//   car.userData.parts.wheelFL.rotation.x += speed * dt / 0.34;
//   scene.add(L.three.instanced(THREE, L.props.pine(), L.props.spots({ count: 300, area: [200, 200] }), mat));
//
// Colours are stored as they look ('#rrggbb'). A renderer with outputEncoding = THREE.sRGBEncoding wants them in linear
// light: pass { linear: true } to geometry, object, instanced and texture then.
(function () {
  'use strict';
  const L = (typeof window !== 'undefined' ? window : globalThis).WorkGames.library;

  const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));

  /** A BufferGeometry with position, normal, uv, color and index. o: { linear: false } */
  function geometry(THREE, mesh, o = {}) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(mesh.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(mesh.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(mesh.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(o.linear ? mesh.col.map(toLinear) : mesh.col, 3));
    g.setIndex(mesh.vertices > 65535 ? new THREE.Uint32BufferAttribute(mesh.idx, 1) : new THREE.Uint16BufferAttribute(mesh.idx, 1));
    g.computeBoundingSphere();
    return g;
  }

  /**
   * A material that draws the corner colours. o: { kind: 'lambert' | 'standard' | 'phong' | 'basic' | 'toon', flat: false,
   * map: a texture, and anything else the three.js material takes }.
   */
  function material(THREE, o = {}) {
    const { kind = 'lambert', ...rest } = o;
    const flat = rest.flat;
    delete rest.flat;
    const Kind = { lambert: THREE.MeshLambertMaterial, standard: THREE.MeshStandardMaterial, phong: THREE.MeshPhongMaterial, basic: THREE.MeshBasicMaterial, toon: THREE.MeshToonMaterial }[kind];
    if (!Kind) throw new Error(`No material kind ${kind}`);
    const m = new Kind({ vertexColors: true, ...rest });
    if (flat && 'flatShading' in m) m.flatShading = true;
    if (kind === 'standard' && rest.roughness === undefined) m.roughness = 0.85;
    return m;
  }

  /**
   * A Group for a mesh, with each of its parts (mesh.parts) inside its own pivot, so turning
   * group.userData.parts.<name> turns the part about its pivot. group.userData.anchors holds mesh.anchors as Vector3s.
   * material: one material, or { base, <part name>: material }. o: { linear: false, shadows: false }
   */
  function object(THREE, mesh, mat, o = {}) {
    const pick = (name) => (mat && !mat.isMaterial ? mat[name] || mat.base : mat) || material(THREE);
    const group = new THREE.Group();
    const add = (to, g, m) => {
      const node = new THREE.Mesh(g, m);
      if (o.shadows) node.castShadow = node.receiveShadow = true;
      to.add(node);
      return node;
    };
    if (mesh.idx.length) add(group, geometry(THREE, mesh, o), pick('base'));
    group.userData.parts = {};
    for (const [name, part] of Object.entries(mesh.parts || {})) {
      const pivot = new THREE.Group();
      pivot.name = name;
      pivot.position.set(...part.pivot);
      const g = geometry(THREE, part.mesh, o);
      g.translate(-part.pivot[0], -part.pivot[1], -part.pivot[2]);
      add(pivot, g, pick(name));
      group.add(pivot);
      group.userData.parts[name] = pivot;
    }
    group.userData.anchors = {};
    for (const [name, a] of Object.entries(mesh.anchors || {})) group.userData.anchors[name] = new THREE.Vector3(...a);
    return group;
  }

  /**
   * Many copies of one mesh in one draw call. places: [{ at, turn, scale }] as L.props.spots gives. Parts are joined into
   * the mesh (copies don't move their parts). o: { linear: false, shadows: false }
   */
  function instanced(THREE, mesh, places, mat, o = {}) {
    const whole = L.shapes.mesh().add(mesh);
    for (const p of Object.values(mesh.parts || {})) whole.add(p.mesh);
    const inst = new THREE.InstancedMesh(geometry(THREE, whole, o), mat || material(THREE), places.length);
    const dummy = new THREE.Object3D();
    places.forEach((p, i) => {
      dummy.position.set(...(p.at || [0, 0, 0]));
      dummy.rotation.set(0, p.turn || 0, 0);
      const s = p.scale === undefined ? 1 : p.scale;
      if (typeof s === 'number') dummy.scale.setScalar(s);
      else dummy.scale.set(...s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (o.shadows) inst.castShadow = inst.receiveShadow = true;
    return inst;
  }

  /**
   * A texture from textures.js (or any { w, h, data }), tiling. o: { repeat: [1, 1], smooth: true, linear: false (true with an
   * sRGB renderer, as for colours), colour: true (false for normal maps and other data, which are never converted) }.
   */
  function texture(THREE, tex, o = {}) {
    const { w, h, data } = tex;
    // three.js puts the first row at the bottom; textures.js puts it at the top
    const flipped = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) flipped.set(data.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    const t = new THREE.DataTexture(flipped, w, h, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    const [rx, ry] = o.repeat || [1, 1];
    t.repeat.set(rx, ry);
    if (o.smooth !== false) {
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true;
    } else t.magFilter = t.minFilter = THREE.NearestFilter;
    if (o.linear && o.colour !== false && THREE.sRGBEncoding !== undefined) t.encoding = THREE.sRGBEncoding;
    t.needsUpdate = true;
    return t;
  }

  L.three = { geometry, material, object, instanced, texture };
})();
