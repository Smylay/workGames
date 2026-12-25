// Contrail: draws the towns that city.js lays out.
//
//   const art = Contrail.cityArt({ THREE, keep, withCloudShadow, heightAt, cell, half });
//   art.night.value = 0.7;                       // 0 by day, 1 in the dark: windows and street lamps
//   const { group, waste } = art.build(city);    // add group to the scene; dispose of everything in waste with it
//
// A town is one painted picture laid on the ground and a handful of instanced meshes, one for each shape. The picture
// lies on the very triangles the land is made of, so it never floats or sinks in. Walls have no textures: the shader draws
// the windows from the size of each box in metres, so storeys are the same height on a house and on a tower. Far off,
// where a window is smaller than a pixel, it fades to the average of wall and glass instead of flickering.
(() => {
  const Contrail = (globalThis.Contrail = globalThis.Contrail || {});

  Contrail.cityArt = ({ THREE, keep, withCloudShadow, heightAt, cell, half }) => {
    const night = { value: 0 };
    const sky = { value: new THREE.Color(0x9fc4e6) }; // what the glass reflects

    // ---------------------------------------------------------------- shapes, all 1 × 1 × 1, standing on y = 0
    const solid = (faces) => {
      const pos = [];
      for (const f of faces) for (let i = 1; i < f.length - 1; i++) pos.push(...f[0], ...f[i], ...f[i + 1]);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      return keep(g);
    };
    const [L, R, F, B] = [-0.5, 0.5, 0.5, -0.5];
    const box = keep(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
    const round = keep(new THREE.CylinderGeometry(0.5, 0.5, 1, 14, 1).translate(0, 0.5, 0));
    const gable = solid([
      [[L, 0, F], [R, 0, F], [R, 1, 0], [L, 1, 0]],
      [[R, 0, B], [L, 0, B], [L, 1, 0], [R, 1, 0]],
      [[R, 0, F], [R, 0, B], [R, 1, 0]],
      [[L, 0, B], [L, 0, F], [L, 1, 0]],
    ]);
    const hip = solid([
      [[L, 0, F], [R, 0, F], [0.24, 1, 0], [-0.24, 1, 0]],
      [[R, 0, B], [L, 0, B], [-0.24, 1, 0], [0.24, 1, 0]],
      [[R, 0, F], [R, 0, B], [0.24, 1, 0]],
      [[L, 0, B], [L, 0, F], [-0.24, 1, 0]],
    ]);
    const arc = Array.from({ length: 7 }, (_, i) => [Math.sin((i / 6) * Math.PI), Math.cos((i / 6) * Math.PI) * 0.5]);
    const vault = solid([
      ...arc.slice(1).map(([y, z], i) => [[L, arc[i][0], arc[i][1]], [R, arc[i][0], arc[i][1]], [R, y, z], [L, y, z]]),
      arc.map(([y, z]) => [R, y, z]),
      arc.map(([y, z]) => [L, y, z]).reverse(),
    ]);
    const dome = keep(new THREE.SphereGeometry(0.5, 12, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 2, 1));

    // ---------------------------------------------------------------- walls
    // skin: x the kind of wall (SKIN in city.js), y a die of its own, z how much of the box is under the street.
    const VERTEX_HEAD = `
      attribute vec3 skin;
      varying vec3 vSkin;
      varying vec4 vWall; // along the wall, up from the street, its length, its height above the street (metres)
      varying vec4 vRoof; // where on the roof, and half its size
      varying float vUp;`;
    const VERTEX = `
      vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      #ifdef ROUND
        float wide = 3.14159 * size.x;
      #else
        float wide = abs(normal.x) > 0.5 ? size.z : size.x;
      #endif
      vSkin = skin;
      vWall = vec4(uv.x * wide, position.y * size.y - skin.z, wide, size.y - skin.z);
      vRoof = vec4(position.xz * size.xz, size.xz * 0.5);
      vUp = normal.y;`;
    const FRAGMENT_HEAD = `
      uniform float night;
      uniform vec3 skyTint;
      varying vec3 vSkin;
      varying vec4 vWall;
      varying vec4 vRoof;
      varying float vUp;
      vec3 cityGlow = vec3(0.0);
      float die(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + vSkin.y * 41.0) * 43758.5453); }
      // 1 between a and b, and the share of the cell that lies between them once the cell is too small to see.
      float span(float f, float a, float b, float blur) { return mix(step(a, f) * step(f, b), b - a, blur); }
      vec3 facade(vec3 wall) {
        float kind = floor(vSkin.x + 0.5);
        if (vUp > 0.5) {
          // A roof: gravel or sheet, patched, inside a parapet.
          #ifdef ROUND
            float edge = vRoof.z - length(vRoof.xy);
          #else
            vec2 e = vRoof.zw - abs(vRoof.xy);
            float edge = min(e.x, e.y);
          #endif
          vec3 top = mix(wall, vec3(dot(wall, vec3(0.333))), 0.45) * 0.7;
          top *= 0.94 + 0.12 * die(floor(vRoof.xy / 5.0));
          if (kind > 5.5 && kind < 6.5) top *= 0.92 + 0.16 * step(0.5, fract(vRoof.x / 7.0));
          return edge < 0.8 && min(vRoof.z, vRoof.w) > 3.0 ? wall * 0.98 : top;
        }
        if (vUp < -0.5 || kind < 0.5) return wall;
        float up = vWall.y;
        float ground = vSkin.z > 0.0 ? mix(0.7, 1.0, smoothstep(0.0, 11.0, up)) : 1.0;
        if (up < 0.0) return wall * 0.62;
        // Storeys and bays that divide the wall evenly.
        float storey = kind > 6.5 ? 2.9 : 3.5;
        float bay = kind < 1.5 ? 3.1 : kind < 2.5 ? 4.6 : kind < 3.5 ? 2.2 : kind < 4.5 ? 5.6 : kind < 5.5 ? 4.4 : kind < 6.5 ? 13.0 : 4.2;
        float rows = max(1.0, floor(vWall.w / storey));
        float cols = max(1.0, floor(vWall.z / bay));
        vec2 at = vec2(vWall.x / vWall.z * cols, up / vWall.w * rows);
        vec2 id = floor(at);
        vec2 f = fract(at);
        vec2 grain = fwidth(vec2(vWall.x / vWall.z * cols, up / vWall.w * rows));
        float bx = smoothstep(0.35, 0.85, grain.x);
        float by = smoothstep(0.35, 0.85, grain.y);
        float lucky = die(id + 3.0);
        float blur = max(bx, by);
        lucky = mix(lucky, 0.5, blur);
        // Glass is dark near the street and takes on the sky higher up.
        vec3 glass = mix(vec3(0.09, 0.12, 0.16), skyTint * 0.62, 0.22 + 0.5 * clamp(up / 130.0, 0.0, 1.0)) * (0.72 + 0.5 * lucky);
        float window = 0.0;
        vec3 body = wall * (0.97 + 0.06 * die(vec2(id.x, 9.0)));
        float share = 0.34; // how many windows are lit in the dark
        if (kind < 1.5) window = span(f.x, 0.24, 0.76, bx) * span(f.y, 0.26, 0.78, by);
        else if (kind < 2.5) {
          window = span(f.y, 0.34, 0.86, by) * (1.0 - 0.8 * span(f.x, 0.0, 0.07, bx));
          share = 0.45;
        } else if (kind < 3.5) {
          // All glass, in the colour of the instance, with thin frames.
          float frame = max(span(f.x, 0.0, 0.1, bx), span(f.y, 0.0, 0.14, by));
          vec3 pane = mix(wall * 1.15, skyTint, 0.2 + 0.42 * clamp(up / 150.0, 0.0, 1.0)) * (0.8 + 0.4 * lucky);
          body = mix(pane, wall * 0.55, frame * 0.8);
          float on = step(1.0 - 0.3, die(id + 17.0));
          cityGlow = vec3(1.0, 0.86, 0.62) * mix(on, 0.3, blur) * (1.0 - frame) * 0.62;
          return body * ground;
        } else if (kind < 4.5) {
          // Balconies: a light rail in front of a shaded recess.
          float rail = span(f.y, 0.0, 0.36, by);
          body = mix(body * 0.62, body * 1.06, max(rail, span(f.x, 0.0, 0.07, bx)));
          window = span(f.y, 0.36, 0.9, by) * span(f.x, 0.3, 0.86, bx);
        } else if (kind < 5.5) {
          // A shop front at the bottom, offices over it.
          float front = step(up, 4.6);
          window = mix(span(f.x, 0.2, 0.8, bx) * span(f.y, 0.26, 0.8, by), step(0.6, up) * step(up, 3.6) * (1.0 - span(f.x, 0.0, 0.12, bx)), front);
          if (up > 3.6 && up < 4.6) body = mix(wall, vec3(0.25) + 0.5 * vec3(die(vec2(id.x, 1.0)), die(vec2(id.x, 2.0)), die(vec2(id.x, 4.0))), 0.55);
          share = mix(0.4, 0.85, front);
        } else if (kind < 6.5) {
          // Sheet metal, gates, and a strip of windows under the roof.
          float rib = fract(vWall.x / 1.6);
          body *= mix(0.93 + 0.12 * step(0.5, rib), 0.99, smoothstep(0.3, 0.8, fwidth(vWall.x / 1.6)));
          float high = up / vWall.w;
          if (vWall.w > 7.0) window = step(0.72, high) * step(high, 0.86);
          if (vWall.z > 16.0 && up < 4.4 && f.x > 0.34 && f.x < 0.66) body = mix(body * 0.45, vec3(0.62, 0.42, 0.2), step(0.6, die(vec2(id.x, 5.0))));
          share = 0.6;
        } else window = span(f.x, 0.34, 0.66, bx) * span(f.y, 0.32, 0.74, by);
        float on = mix(step(1.0 - share, die(id + 17.0)), share, blur);
        vec3 lamp = mix(vec3(1.0, 0.74, 0.42), vec3(0.86, 0.94, 1.0), step(0.74, die(id + 29.0)) * (1.0 - blur));
        cityGlow = lamp * on * window * 0.95;
        return mix(body, glass, window) * ground;
      }`;
    const walls = (isRound) => {
      const m = keep(new THREE.MeshLambertMaterial({ flatShading: true }));
      if (isRound) m.defines = { ROUND: 1 };
      m.onBeforeCompile = (sh) => {
        sh.uniforms.night = night;
        sh.uniforms.skyTint = sky;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX}`);
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
          .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = facade(diffuseColor.rgb);')
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += cityGlow * night;');
      };
      m.customProgramCacheKey = () => (isRound ? 'contrail-round' : 'contrail-box');
      return m;
    };
    const wallMat = walls(false);
    const roundMat = walls(true);
    const roofMat = keep(new THREE.MeshLambertMaterial({ flatShading: true }));
    const glowMat = keep(new THREE.MeshBasicMaterial());

    // ---------------------------------------------------------------- one town
    const color = new THREE.Color();
    function instances(list, geo, mat, ball, waste, group) {
      if (!list.length) return;
      // The shape is shared; only the walls need something of their own for each box.
      const g = new THREE.BufferGeometry();
      if (geo.index) g.setIndex(geo.index);
      for (const name of Object.keys(geo.attributes)) g.setAttribute(name, geo.attributes[name]);
      if (mat === wallMat || mat === roundMat) g.setAttribute('skin', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((o) => [o.skin || 0, o.s || 0, o.street || 0])), 3));
      g.boundingSphere = ball; // of the whole town, so that three.js can leave it out when it is behind the camera
      const mesh = new THREE.InstancedMesh(g, mat, list.length);
      const m = mesh.instanceMatrix.array;
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
      list.forEach((o, i) => {
        const c = Math.cos(o.a);
        const s = Math.sin(o.a);
        m.set([c * 2 * o.hw, 0, s * 2 * o.hw, 0, 0, o.y1 - o.y0, 0, 0, -s * 2 * o.hd, 0, c * 2 * o.hd, 0, o.x, o.y0, o.z, 1], i * 16);
        color.set(o.color);
        if (mat !== glowMat) color.multiplyScalar(0.95 + ((o.s || 0) * 7 % 1) * 0.1);
        color.toArray(mesh.instanceColor.array, i * 3);
      });
      group.add(mesh);
      waste.push(g, mesh);
    }
    /** The painted ground, on the triangles of the land itself. */
    function ground(city, pixels, waste, group) {
      const makeCanvas = (size) => {
        const c = document.createElement('canvas');
        c.width = c.height = size;
        return c;
      };
      const pic = Contrail.paintCity(city, makeCanvas, pixels);
      const x0 = city.x - pic.span / 2;
      const z0 = city.z - pic.span / 2;
      const pos = [];
      const uv = [];
      const idx = [];
      const n = Math.round((half * 2) / cell) + 1;
      const lo = (v) => Math.max(0, Math.floor((v + half) / cell));
      const hi = (v) => Math.min(n - 1, Math.ceil((v + half) / cell));
      const [i0, i1, j0, j1] = [lo(x0), hi(x0 + pic.span), lo(z0), hi(z0 + pic.span)];
      const w = i1 - i0 + 1;
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const x = i * cell - half;
          const z = j * cell - half;
          pos.push(x, heightAt(x, z) + 0.6, z);
          uv.push((x - x0) / pic.span, 1 - (z - z0) / pic.span);
          if (i === i1 || j === j1) continue;
          const k = (j - j0) * w + (i - i0);
          // The land splits its cells along the same diagonal.
          idx.push(k, k + w, k + 1, k + 1, k + w, k + w + 1);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      const picture = (canvas) => {
        const t = new THREE.CanvasTexture(canvas);
        t.magFilter = THREE.NearestFilter;
        t.anisotropy = 4;
        waste.push(t);
        return t;
      };
      // No slope factor: seen from afar it would pull the ground in front of the houses.
      const mat = new THREE.MeshLambertMaterial({ map: picture(pic.ground), alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -5 });
      if (night.value > 0.15) {
        mat.emissiveMap = picture(pic.lamps);
        mat.emissive.setScalar(night.value * 0.9);
      }
      mat.onBeforeCompile = withCloudShadow;
      const mesh = new THREE.Mesh(g, mat);
      mesh.userData.town = city.tier;
      group.add(mesh);
      waste.push(g, mat);
    }
    function build(city, pixels) {
      const group = new THREE.Group();
      const waste = [];
      ground(city, pixels, waste, group);
      const ball = new THREE.Sphere(new THREE.Vector3(city.x, heightAt(city.x, city.z) + 40, city.z), city.reach + 260);
      const add = (list, geo, mat) => instances(list, geo, mat, ball, waste, group);
      add(city.boxes, box, wallMat);
      add(city.rounds, round, roundMat);
      add(city.gables, gable, roofMat);
      add(city.hips, hip, roofMat);
      add(city.vaults, vault, roofMat);
      add(city.domes, dome, roofMat);
      add(city.glows.filter((o) => !o.night || night.value > 0.15), box, glowMat);
      return { group, waste };
    }
    return { build, night, sky };
  };
})();
