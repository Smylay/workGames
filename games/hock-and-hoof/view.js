// Hock and Hoof: the picture. Up to three horses, the first of them the one that is ridden, and the camera. Only draws.
//
//   const view = HockAndHoof.View(canvas);
//   view.size(cssWidth, cssHeight, quality);
//   view.mount(coat, seed);  view.place(x, z, heading);   // view.horse is then the HorseMoves to ride
//   view.cast([{ genes, seed, age, tack, x, z, h, coat }, …]);  // loose horses instead: view.actors[i].horse, and .rig
//   view.orbit = { far, up, turn, side }                  // the camera beside the first horse, or beside orbit.at
//   view.camera = 'behind' | 'above' | 'saddle'
//   view.actors[i].mood = (pose) => …, .eyes = 0 to 1     // how it feels: changes to its pose, and its eyes shutting
//   view.outside(country)                                 // out of the ring, into a trail (country.js); null: back again
//   view.glance(place)                                    // turn to look at something for a moment
//   view.frame(dt)
(function () {
  'use strict';
  const H = (window.HockAndHoof = window.HockAndHoof || {});
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  // how far behind, how high, how far to the right of her (so she does not hide the line ahead), how far ahead it looks
  // and how high there, field of view, how fast it swings round
  const CAMERAS = {
    behind: { far: 6.6, up: 4.1, side: 0.75, ahead: 5.4, at: 0.7, fov: 44, lag: 3.2 },
    above: { far: 12.5, up: 12, side: 0, ahead: 5.5, at: 0, fov: 42, lag: 1.9 },
    saddle: { far: 0, up: 0, ahead: 9, at: 0.55, fov: 62, lag: 9 },
  };

  H.View = function (canvas) {
    const THREE = window.THREE;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    renderer.outputEncoding = THREE.LinearEncoding;
    const paint = window.HorsePaint(THREE, renderer);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.12, 420);
    const arena = H.Arena(THREE, paint);
    scene.add(arena.group);
    const barn = H.Barn(THREE, arena, paint);
    const ridden = window.HorseRig(THREE, { age: 4, rider: true, tack: 'all' });
    scene.add(ridden.group);
    const hidden = new Set(['face', 'hair', 'cap', 'glasses', 'gold', 'bead']); // hers, when looking through her eyes

    const me = {
      camera: 'behind', time: 0, cut: true, arena, barn, paint, renderer, three: camera, scene,
      actors: [], // the horses on screen: { rig, horse, age, seed }
      get horse() { return me.actors[0] && me.actors[0].horse; },
      get rig() { return me.actors[0] ? me.actors[0].rig : ridden; },
      ground: undefined, // the height of the ground: ground(x, z). Flat if there is none
      reach: 3.8, // how far from the horse shadows are worked out
      orbit: null, // { far, up, turn, side }: the slow swing round the horse behind the menus
    };
    let [W, T] = [0, 0];
    let facing = 0;
    let bob = 0;
    const eye = new THREE.Vector3();
    const look = new THREE.Vector3();
    const wantEye = new THREE.Vector3();
    const wantLook = new THREE.Vector3();
    const v = new THREE.Vector3();
    const near = H.near;

    let place = arena; // what is under the hooves: the ring or a trail
    me.outside = (country) => {
      if (place !== arena) place.group.visible = false;
      place = country || arena;
      arena.group.visible = !country;
      if (country) {
        if (country.group.parent !== scene) scene.add(country.group);
        country.group.visible = true;
      }
      me.ground = country ? country.ground : undefined;
      camera.far = country ? 760 : 420;
    };
    const floor = (x, z) => (me.ground ? me.ground(x, z) : 0);
    let glance = null;
    me.glance = (at) => (glance = at && { at, t: 0 });

    me.size = (w, h, quality = 1) => {
      const k = clamp((window.devicePixelRatio || 1) * 1.25, 1, 1.75) * quality; // a little finer than the screen, to smooth the edges
      W = Math.max(320, Math.round(w * k));
      T = Math.max(180, Math.round(h * k));
      renderer.setSize(W, T, false);
      paint.size(W, T);
      camera.aspect = W / T;
    };
    // ---------------------------------------------------------------- horses
    const spare = []; // loose rigs to use again: { rig, age }
    const ageOf = (age) => (age >= 4 ? 4 : Math.max(0.02, Math.round(age * 8) / 8)); // an eighth of a year is close enough
    /** A rig for a loose horse of this age: the ridden one with nobody on it, or one from the spares. */
    function rigFor(age, taken) {
      if (age === 4 && !taken.has(ridden)) return ridden;
      let s = spare.find((q) => q.age === age && !taken.has(q.rig));
      if (!s) {
        // no more than two spares are kept: they are heavy
        const old = spare.findIndex((q) => !taken.has(q.rig));
        if (spare.length >= 2 && old >= 0) spare.splice(old, 1)[0].rig.dispose();
        s = { age, rig: window.HorseRig(THREE, { age, rider: false, tack: 'collar' }) };
        scene.add(s.rig.group);
        spare.push(s);
      }
      return s.rig;
    }
    const settle = (a) => {
      pose(a);
      a.rig.settle([-0.5, 0, 0]);
    };
    me.settle = settle;
    function put(a, x, z, heading) {
      a.horse = window.HorseMoves.create({ bones: a.rig.frame.bones, x, z, heading, seed: a.seed, ground: me.ground });
      settle(a);
      return a.horse;
    }
    const visible = () => {
      for (const r of [ridden, ...spare.map((q) => q.rig)]) r.group.visible = me.actors.some((a) => a.rig === r);
    };
    /** A dirty coat or a shining one, as the painter wants it. coat: { mud, shine, seed }, or data made already. */
    const dirt = (coat) => coat && { data: coat.data || H.coatOf(coat), wide: H.COAT.NX, tall: H.COAT.NY, x0: H.COAT.X0, cell: H.COAT.CELL };
    /** Sit her on a horse with this coat. */
    me.mount = (genes, seed = 1, age = 7, coat = null) => {
      const was = me.actors[0];
      ridden.show({ rider: true, tack: 'saddle' });
      paint.dress(ridden, window.HorseCoats.look(genes, age), dirt(coat));
      me.actors = [{ rig: ridden, seed, age: 4, horse: was && was.horse }];
      visible();
    };
    me.place = (x, z, heading) => {
      facing = heading;
      me.cut = true;
      return put(me.actors[0], x, z, heading);
    };
    /** Loose horses, with nobody riding. The first is the one the camera looks at. */
    me.cast = (list) => {
      const taken = new Set();
      me.actors = list.map((c) => {
        const age = ageOf(c.age);
        const rig = rigFor(age, taken);
        taken.add(rig);
        rig.show({ rider: false, tack: c.tack || 'collar' });
        for (const m of rig.meshes) if (hidden.has(m.part) && !m.ghost) m.visible = false;
        paint.dress(rig, window.HorseCoats.look(c.genes, c.age), dirt(c.coat));
        const a = { rig, age, seed: c.seed || 1, id: c.id };
        put(a, c.x, c.z, c.h);
        return a;
      });
      visible();
      return me.actors;
    };
    function pose({ rig, horse, mood }) {
      const { x, y, z, heading } = horse.at;
      rig.group.position.set(x, y, z);
      rig.group.rotation.y = heading;
      const p = horse.pose();
      if (mood) mood(p);
      rig.pose(p);
      rig.group.updateMatrixWorld(true);
    }

    function aim(dt) {
      const { x, y, z, heading } = me.horse.at;
      const speed = me.horse.speed;
      const tall = clamp(1.25 - camera.aspect, 0, 0.8); // a narrow screen: further back
      if (me.orbit) {
        const o = me.orbit;
        o.time = (o.time || 0) + dt;
        const a = o.turn + Math.sin(o.time * 0.11) * (o.swing === undefined ? 0.45 : o.swing);
        const far = o.far * (1 + tall * 1.25);
        const [ox, oy, oz] = o.at || [x, y, z];
        wantEye.set(ox + Math.cos(a) * far, oy + o.up, oz + Math.sin(a) * far);
        // the horse stands beside the menu, not behind it
        const side = o.side * (1 - tall * 1.25);
        wantLook.set(ox - Math.sin(a) * side, oy + (o.look || 1.2) - tall * (o.low === undefined ? 3.1 : o.low), oz + Math.cos(a) * side);
        const k = me.cut || !o.glide ? 1 : 1 - Math.exp(-dt * o.glide);
        eye.lerp(wantEye, k);
        look.lerp(wantLook, k);
        camera.fov = o.fov || 34;
      } else {
        const c = CAMERAS[me.camera];
        facing += near(heading - facing) * (me.cut ? 1 : 1 - Math.exp(-dt * c.lag));
        // look into a turn a little
        const into = facing + clamp(me.horse.turn * 0.22, -0.2, 0.2);
        const [fx, fz] = [Math.cos(facing), -Math.sin(facing)];
        if (me.camera === 'saddle') {
          v.copy(ridden.at.rhead).applyMatrix4(ridden.group.matrixWorld);
          bob = me.cut ? v.y : lerp(bob, v.y, 1 - Math.exp(-dt * 7)); // most of the bounce is taken out: it makes people sick
          eye.set(v.x + Math.cos(heading) * 0.1, bob + 0.09, v.z - Math.sin(heading) * 0.1);
          wantLook.set(x + Math.cos(into) * c.ahead, 0, z - Math.sin(into) * c.ahead);
          wantLook.y = c.at + floor(wantLook.x, wantLook.z);
          look.lerp(wantLook, me.cut ? 1 : 1 - Math.exp(-dt * 10));
        } else {
          const far = (c.far + speed * 0.13) * (1 + tall * 0.55);
          const [rx, rz] = [-fz * c.side, fx * c.side];
          wantEye.set(x - fx * far + rx, y + c.up * (1 + tall * 0.4), z - fz * far + rz);
          wantLook.set(x + Math.cos(into) * c.ahead + rx, 0, z - Math.sin(into) * c.ahead + rz);
          wantLook.y = c.at + floor(wantLook.x, wantLook.z);
          wantEye.y = Math.max(wantEye.y, floor(wantEye.x, wantEye.z) + 1.3);
          // over hills the camera follows the ground a little late, as somebody riding behind would
          const [ey, ly] = [eye.y, look.y];
          eye.copy(wantEye);
          look.copy(wantLook);
          if (me.ground && !me.cut) {
            eye.y = lerp(ey, wantEye.y, 1 - Math.exp(-dt * 4));
            look.y = lerp(ly, wantLook.y, 1 - Math.exp(-dt * 4));
          }
        }
        camera.fov = lerp(camera.fov, (c.fov + speed * 0.5) * (1 + tall * 0.28), me.cut ? 1 : 1 - Math.exp(-dt * 3));
      }
      camera.position.copy(eye);
      camera.up.set(0, 1, 0);
      v.copy(look);
      if (glance && (glance.t += dt) < 2) {
        // part of the way round to it, and back
        const w = Math.sin((glance.t / 2) * Math.PI) ** 0.7 * 0.62;
        const far = look.distanceTo(eye);
        wantLook.set(...glance.at).sub(eye).setLength(far).add(eye);
        v.lerp(wantLook, w);
      }
      camera.lookAt(v);
      camera.updateProjectionMatrix();
      const inside = !me.orbit && me.camera === 'saddle';
      if (ridden.seat.rider) for (const m of ridden.meshes) if (hidden.has(m.part) && !m.ghost) m.visible = !inside;
      me.cut = false;
    }

    /** One frame. The horse must have been stepped already. */
    me.frame = (dt, { draw = true } = {}) => {
      me.time += dt;
      for (const { horse } of me.actors) for (const e of horse.events) if (e.type === 'hoof') place.hoof(e, horse.at.heading, horse.speed);
      place.step(dt, me.horse.at);
      for (const a of me.actors) {
        pose(a);
        a.rig.flow(dt, [-a.horse.speed - 0.5, 0, 0]);
        if (a.eyes) a.rig.lids.x = Math.max(a.rig.lids.x, a.eyes);
      }
      aim(dt);
      if (!draw) return;
      for (const a of me.actors) a.rig.finish();
      const { x, y, z } = me.horse.at;
      const focus = me.orbit && me.orbit.at ? me.orbit.at : [x, y, z];
      paint.render(scene, camera, { time: me.time, focus: [focus[0], focus[1] + 1.2, focus[2]], reach: me.reach, hide: place.meshes });
    };
    me.dispose = () => {
      ridden.dispose();
      spare.forEach((q) => q.rig.dispose());
      for (const m of arena.meshes) m.geometry.dispose();
      renderer.dispose();
      const lose = renderer.getContext().getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    };
    return me;
  };
  H.CAMERAS = Object.keys(CAMERAS);
})();
