// Rally: what the wheels leave behind in the real picture: tracks on the ground, and dust, snow, water and stones in the air.
//
//   const spray = Rally.makeSpray(THREE, { make, scene, uniforms });    spray.frame(dt, car);  spray.load(eye);  spray.clear()
(() => {
  const Rally = (globalThis.Rally = globalThis.Rally || {});
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
  const TRACKS = 4400; // pieces of track, 22 cm each, for all four wheels
  const PUFFS = 2600;
  // How dark a rolling and a sliding wheel mark each surface, and the number the shader knows it by.
  const INK = {
    tarmac: [0, 1, 0], wet: [0.1, 0.7, 1], hardpack: [0.35, 0.9, 2], gravel: [0.55, 1, 3], mud: [0.85, 1, 4], snow: [0.8, 1, 5], ice: [0.2, 0.6, 6], grass: [0.45, 0.8, 7], drift: [0.9, 1, 5],
    slick: [0.45, 0.9, 2], sodden: [0.65, 1, 3], soaked: [0.6, 0.9, 7],
  };
  // In the air: seconds it lasts, how fast it grows and falls, how thick it is, the number the shader knows it by.
  const AIR = {
    dust: { life: 3.2, grow: 2.9, fall: -0.08, thick: 1, up: 1.1, kind: 0 },
    snow: { life: 1.5, grow: 1.7, fall: 0.9, thick: 1, up: 1.6, kind: 1 },
    water: { life: 0.9, grow: 1.4, fall: 1.6, thick: 0.7, up: 1.1, kind: 2 },
    mud: { kind: 0, bitsOnly: true },
  };

  function makeSpray(THREE, { make, scene, uniforms }) {
    const G = Rally.GLSL;
    const luck = Rally.dice(3);
    // Drawn over the picture without touching its alpha, which says what the car is and what moves (real.js).
    const OVER = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };

    // ---------------------------------------------------------------- tracks
    const place = new THREE.BufferAttribute(new Float32Array(TRACKS * 12), 3).setUsage(THREE.DynamicDrawUsage);
    const look = new THREE.BufferAttribute(new Float32Array(TRACKS * 16), 4).setUsage(THREE.DynamicDrawUsage); // side, metres, strength
    const kind = new THREE.BufferAttribute(new Float32Array(TRACKS * 4), 1).setUsage(THREE.DynamicDrawUsage);
    const index = new Uint32Array(TRACKS * 6);
    for (let q = 0; q < TRACKS; q++) index.set([q * 4, q * 4 + 2, q * 4 + 1, q * 4 + 1, q * 4 + 2, q * 4 + 3], q * 6);
    const lines = new THREE.BufferGeometry();
    lines.setAttribute('position', place);
    lines.setAttribute('aM', look);
    lines.setAttribute('aK', kind);
    lines.setIndex(new THREE.BufferAttribute(index, 1));
    const ink = make(G.MARK_V, G.MARK_F, { uniforms: { uDirt: uniforms.uDirt }, side: THREE.DoubleSide, ...OVER });
    const tracks = new THREE.Mesh(lines, ink);
    tracks.frustumCulled = false;
    tracks.renderOrder = 1;
    scene.add(tracks);
    let next = 0;
    let fresh = 0; // pieces not yet sent to the graphics chip
    const last = [null, null, null, null];
    function track(car) {
      for (const w of car.wheels) {
        const l = last[w.i];
        if (!w.down) {
          last[w.i] = null;
          continue;
        }
        const s = w.g.surface;
        const [roll, slip, number] = INK[(s.t > 0.5 ? s.b : s.a).id];
        const a = Math.max(roll, slip * clamp((w.rub - 0.8) / 4)) * clamp(w.load / 2600, 0.3, 1);
        const now = { x: w.px, y: w.py + 0.025, z: w.pz, a, along: l ? l.along : 0, nx: 0, nz: 0 };
        if (!l) {
          last[w.i] = now;
          continue;
        }
        const dx = now.x - l.x;
        const dz = now.z - l.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.22) continue;
        const wide = 0.115 + 0.05 * clamp(w.rub / 8);
        now.nx = (-dz / d) * wide;
        now.nz = (dx / d) * wide;
        now.along = l.along + d;
        if (d < 4) {
          const q = next++ % TRACKS;
          const nx = l.nx || now.nx;
          const nz = l.nz || now.nz;
          place.array.set([l.x + nx, l.y, l.z + nz, l.x - nx, l.y, l.z - nz, now.x + now.nx, now.y, now.z + now.nz, now.x - now.nx, now.y, now.z - now.nz], q * 12);
          look.array.set([1, l.along, l.a, 0, -1, l.along, l.a, 0, 1, now.along, a, 0, -1, now.along, a, 0], q * 16);
          kind.array.fill(number, q * 4, q * 4 + 4);
          fresh++;
        }
        last[w.i] = now;
      }
    }

    // ---------------------------------------------------------------- in the air
    const puffs = [];
    const spare = [];
    const owed = [0, 0, 0, 0];
    const add = (x, y, z, ground, vx, vy, vz, life, size, grow, fall, a, number) => {
      const p = spare.pop() || {};
      Object.assign(p, { x, y, z, g: ground, vx, vy, vz, age: 0, life, size, grow, fall, a, seed: luck(), kind: number, depth: 0 });
      puffs.push(p);
    };
    function throwUp(dt, car) {
      const { f, r } = car;
      const j = () => luck() - 0.5;
      for (const w of car.wheels) {
        const s = w.g.surface;
        const air = AIR[(s.t > 0.5 ? s.b : s.a).spray];
        if (!w.down || !air) continue;
        // Less while pulling away: a car that stands in its own cloud cannot be seen.
        const work = (clamp((car.speed - 5) / 26) * 0.6 + clamp((w.rub - 1.2) / 8)) * (0.25 + 0.75 * clamp(car.speed / 14));
        owed[w.i] += dt * work * 46 * clamp(w.load / 3000, 0.2, 1.3);
        while (owed[w.i] >= 1) {
          owed[w.i]--;
          const back = clamp(w.spin * 0.32 - w.vx, -4, 14); // the tread throws it back; the car drags some of it along
          const vx = car.vx * 0.3 - f[0] * back * 0.32 + r[0] * j() * 1.8;
          const vz = car.vz * 0.3 - f[2] * back * 0.32 + r[2] * j() * 1.8;
          const x = w.px - f[0] * 0.25 + j() * 0.25;
          const z = w.pz - f[2] * 0.25 + j() * 0.25;
          if (!air.bitsOnly) add(x, w.py + 0.15, z, w.py, vx, 0.5 + luck() * air.up, vz, air.life * (0.7 + luck() * 0.7), 0.28 + luck() * 0.35, air.grow, air.fall, (0.22 + work * 0.5) * air.thick, air.kind);
          for (let q = 0; q < 3; q++) {
            if (luck() > work * 0.85) continue;
            const big = (0.008 + luck() * luck() * 0.028) * (air.kind === 1 ? 1.6 : 1);
            add(x, w.py + 0.05, z, w.py, vx * 1.7 + j() * 3.4, 1 + luck() * 3.4, vz * 1.7 + j() * 3.4, 0.5 + luck() * 0.5, big, 0, 9.8, 1, 10 + air.kind);
          }
        }
      }
    }
    function drift(dt) {
      const slow = Math.exp(-dt * 2);
      let kept = 0;
      for (const p of puffs) {
        p.age += dt;
        if (p.age > p.life) {
          spare.push(p);
          continue;
        }
        if (p.fall < 5) {
          p.vx = p.vx * slow + 0.35 * dt; // a little wind
          p.vy *= slow;
          p.vz *= slow;
        }
        p.vy -= p.fall * dt;
        p.x += p.vx * dt;
        p.y = Math.max(p.g + 0.01, p.y + p.vy * dt);
        p.z += p.vz * dt;
        puffs[kept++] = p;
      }
      puffs.length = kept;
      if (kept > PUFFS) spare.push(...puffs.splice(0, kept - PUFFS));
    }
    const sheet = new THREE.InstancedBufferGeometry();
    sheet.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    sheet.setIndex([0, 1, 2, 0, 2, 3]);
    const parts = ['aP', 'aQ', 'aV'].map((name) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4).setUsage(THREE.DynamicDrawUsage);
      sheet.setAttribute(name, a);
      return a;
    });
    const thick = { value: 1 };
    const haze = make(G.PUFF_V, G.PUFF_F, { uniforms: { uDirt: uniforms.uDirt, uThick: thick }, ...OVER });
    const cloud = new THREE.Mesh(sheet, haze);
    cloud.frustumCulled = false;
    cloud.renderOrder = 5;
    scene.add(cloud);

    return {
      get puffs() {
        return puffs.length;
      },
      set thick(v) {
        thick.value = v;
      },
      frame(dt, car) {
        track(car);
        throwUp(dt, car);
        drift(dt);
      },
      /** Send what is new to the graphics chip, the furthest puffs first. */
      load(eye) {
        if (fresh) {
          const from = (next - fresh) % TRACKS;
          const whole = fresh > 400 || from < 0 || from + fresh > TRACKS;
          for (const [a, size] of [[place, 12], [look, 16], [kind, 4]]) {
            a.updateRange.offset = whole ? 0 : from * size;
            a.updateRange.count = whole ? -1 : fresh * size;
            a.needsUpdate = true;
          }
          fresh = 0;
        }
        const e = eye.matrixWorldInverse.elements;
        for (const p of puffs) p.depth = -(e[2] * p.x + e[6] * p.y + e[10] * p.z + e[14]);
        puffs.sort((a, b) => b.depth - a.depth);
        const [at, state, way] = parts.map((a) => a.array);
        puffs.forEach((p, i) => {
          const t = p.age / p.life;
          const o = i * 4;
          at[o] = p.x;
          at[o + 1] = p.y;
          at[o + 2] = p.z;
          at[o + 3] = p.size + p.grow * t ** 0.62;
          state[o] = t;
          state[o + 1] = p.a;
          state[o + 2] = p.seed;
          state[o + 3] = p.kind;
          way[o] = p.vx;
          way[o + 1] = p.vy;
          way[o + 2] = p.vz;
          way[o + 3] = p.g;
        });
        sheet.instanceCount = puffs.length;
        cloud.visible = puffs.length > 0;
        for (const a of parts) {
          a.updateRange.count = Math.max(4, puffs.length * 4);
          a.needsUpdate = true;
        }
      },
      clear() {
        for (const a of [place, look]) a.array.fill(0);
        next = 0;
        fresh = TRACKS;
        last.fill(null);
        puffs.length = 0;
        owed.fill(0);
      },
      close() {
        scene.remove(tracks, cloud);
        for (const o of [lines, ink, sheet, haze]) o.dispose();
      },
    };
  }

  Object.assign(Rally, { makeSpray });
})();
