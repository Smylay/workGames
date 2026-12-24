// Hock and Hoof: the picture. One ridden horse in the ring, and the camera. Only draws.
//
//   const view = HockAndHoof.View(canvas);
//   view.size(cssWidth, cssHeight, quality);
//   view.mount(coat, seed);  view.place(x, z, heading);   // view.horse is then the HorseMoves to ride
//   view.camera = 'behind' | 'above' | 'saddle'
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
    const rig = window.HorseRig(THREE, { age: 4, rider: true, tack: 'saddle' });
    scene.add(rig.group);
    const hidden = new Set(['face', 'hair', 'cap', 'glasses', 'gold', 'bead']); // hers, when looking through her eyes

    const me = {
      camera: 'behind', horse: null, time: 0, cut: true, arena, paint, rig, renderer, three: camera,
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

    me.size = (w, h, quality = 1) => {
      const k = clamp((window.devicePixelRatio || 1) * 1.25, 1, 1.75) * quality; // a little finer than the screen, to smooth the edges
      W = Math.max(320, Math.round(w * k));
      T = Math.max(180, Math.round(h * k));
      renderer.setSize(W, T, false);
      paint.size(W, T);
      camera.aspect = W / T;
    };
    /** Sit her on a horse with this coat. */
    me.mount = (genes, seed = 1) => {
      paint.dress(rig, window.HorseCoats.look(genes, 7));
      me.seed = seed;
    };
    me.place = (x, z, heading) => {
      me.horse = window.HorseMoves.create({ bones: rig.frame.bones, x, z, heading, seed: me.seed });
      facing = heading;
      me.cut = true;
      pose();
      rig.settle([-0.5, 0, 0]);
      return me.horse;
    };
    function pose() {
      const { x, y, z, heading } = me.horse.at;
      rig.group.position.set(x, y, z);
      rig.group.rotation.y = heading;
      rig.pose(me.horse.pose());
      rig.group.updateMatrixWorld(true);
    }

    function aim(dt) {
      const { x, y, z, heading } = me.horse.at;
      const speed = me.horse.speed;
      const tall = clamp(1.25 - camera.aspect, 0, 0.8); // a narrow screen: further back
      if (me.orbit) {
        const o = me.orbit;
        o.time = (o.time || 0) + dt;
        const a = o.turn + Math.sin(o.time * 0.11) * 0.45;
        wantEye.set(x + Math.cos(a) * o.far * (1 + tall * 1.25), o.up, z + Math.sin(a) * o.far * (1 + tall * 1.25));
        // the horse stands beside the menu, not behind it
        const side = o.side * (1 - tall * 1.25);
        wantLook.set(x - Math.sin(a) * side, 1.2 - tall * 3.1, z + Math.cos(a) * side);
        eye.copy(wantEye);
        look.copy(wantLook);
        camera.fov = 34;
      } else {
        const c = CAMERAS[me.camera];
        facing += near(heading - facing) * (me.cut ? 1 : 1 - Math.exp(-dt * c.lag));
        // look into a turn a little
        const into = facing + clamp(me.horse.turn * 0.22, -0.2, 0.2);
        const [fx, fz] = [Math.cos(facing), -Math.sin(facing)];
        if (me.camera === 'saddle') {
          v.copy(rig.at.rhead).applyMatrix4(rig.group.matrixWorld);
          bob = me.cut ? v.y : lerp(bob, v.y, 1 - Math.exp(-dt * 7)); // most of the bounce is taken out: it makes people sick
          eye.set(v.x + Math.cos(heading) * 0.1, bob + 0.09, v.z - Math.sin(heading) * 0.1);
          wantLook.set(x + Math.cos(into) * c.ahead, c.at, z - Math.sin(into) * c.ahead);
          look.lerp(wantLook, me.cut ? 1 : 1 - Math.exp(-dt * 10));
        } else {
          const far = (c.far + speed * 0.13) * (1 + tall * 0.55);
          const [rx, rz] = [-fz * c.side, fx * c.side];
          wantEye.set(x - fx * far + rx, y + c.up * (1 + tall * 0.4), z - fz * far + rz);
          wantLook.set(x + Math.cos(into) * c.ahead + rx, c.at, z - Math.sin(into) * c.ahead + rz);
          eye.copy(wantEye);
          look.copy(wantLook);
        }
        camera.fov = lerp(camera.fov, (c.fov + speed * 0.5) * (1 + tall * 0.28), me.cut ? 1 : 1 - Math.exp(-dt * 3));
      }
      camera.position.copy(eye);
      camera.up.set(0, 1, 0);
      camera.lookAt(look);
      camera.updateProjectionMatrix();
      const inside = !me.orbit && me.camera === 'saddle';
      for (const m of rig.meshes) if (hidden.has(m.part) && !m.ghost) m.visible = !inside;
      me.cut = false;
    }

    /** One frame. The horse must have been stepped already. */
    me.frame = (dt, { draw = true } = {}) => {
      me.time += dt;
      const { horse } = me;
      for (const e of horse.events) if (e.type === 'hoof') arena.hoof(e, horse.at.heading, horse.speed);
      arena.step(dt);
      pose();
      rig.flow(dt, [-horse.speed - 0.5, 0, 0]);
      aim(dt);
      if (!draw) return;
      rig.finish();
      const { x, z } = horse.at;
      paint.render(scene, camera, { time: me.time, focus: [x, 1.2, z], reach: 3.8, hide: arena.meshes });
    };
    me.dispose = () => {
      rig.dispose();
      for (const m of arena.meshes) m.geometry.dispose();
      renderer.dispose();
      const lose = renderer.getContext().getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    };
    return me;
  };
  H.CAMERAS = Object.keys(CAMERAS);
})();
