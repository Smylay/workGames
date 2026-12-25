// Hock and Hoof: the play for grooming. The horse stands in the yard, and the mouse or a finger moves the brush.
(function () {
  'use strict';
  const H = (window.HockAndHoof = window.HockAndHoof || {});
  H.PLAYS = H.PLAYS || {};
  const lerp = (a, b, t) => a + (b - a) * t;

  /**
   * Finding the place on a horse that is under the mouse, without asking the graphics card: a few thousand points of its
   * coat are moved with its bones, and the nearest one on the screen is the place.
   */
  function surface(THREE, rig) {
    const mesh = rig.meshes.find((m) => m.part === 'horse');
    const g = mesh.geometry.attributes;
    const was = g.built || g.position; // where each point was modelled: the squares of the coat go by that
    const { NX, NY, CELL, X0 } = H.COAT;
    const reach = new Uint8Array(NX * NY * 2);
    const seen = new Set();
    const pick = [];
    for (let i = 0; i < was.count; i++) {
      const [x, y, z] = [was.getX(i), was.getY(i), was.getZ(i)];
      const side = z > 0 ? 1 : 0;
      const [c, r] = [Math.floor((x - X0) / CELL), Math.floor(y / CELL)];
      if (c >= 0 && c < NX && r >= 5 && r < NY && Math.abs(z) > 0.015) {
        // the insides of the legs cannot be reached from here
        const nz = g.normal.getZ(i) * (z > 0 ? 1 : -1);
        if (nz > -0.1) for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) if (c + a >= 0 && c + a < NX && r + b >= 0 && r + b < NY) reach[side * NX * NY + (r + b) * NX + c + a] = 1;
      }
      const key = `${Math.round(x / 0.034)},${Math.round(y / 0.034)},${Math.round(z / 0.034)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pick.push(i);
    }
    const n = pick.length;
    const at = new Float32Array(n * 3);
    const face = new Float32Array(n * 3);
    const p = new THREE.Vector3();
    const q = new THREE.Vector3();
    /** Move the points to where the horse is now. */
    function follow() {
      for (let k = 0; k < n; k++) {
        const i = pick[k];
        p.fromBufferAttribute(g.position, i);
        q.fromBufferAttribute(g.normal, i).multiplyScalar(0.02).add(p);
        mesh.boneTransform(i, p);
        mesh.boneTransform(i, q);
        p.applyMatrix4(mesh.matrixWorld).toArray(at, k * 3);
        q.applyMatrix4(mesh.matrixWorld).sub(p).normalize().toArray(face, k * 3);
      }
    }
    const v = new THREE.Vector3();
    const eye = new THREE.Vector3();
    /** What is at this place of the screen, x and y from -1 to 1: { side, on: [x, y], at, face }, or null beside the horse. */
    function under(camera, sx, sy) {
      camera.getWorldPosition(eye);
      const near = [];
      const wide = camera.aspect;
      let close = 1e9;
      for (let k = 0; k < n; k++) {
        v.fromArray(at, k * 3);
        const [dx, dy, dz] = [eye.x - v.x, eye.y - v.y, eye.z - v.z];
        if (face[k * 3] * dx + face[k * 3 + 1] * dy + face[k * 3 + 2] * dz < 0) continue;
        v.project(camera);
        const d = Math.hypot((v.x - sx) * wide, v.y - sy);
        if (d > 0.045) continue;
        const far = Math.hypot(dx, dy, dz);
        near.push([k, d, far]);
        close = Math.min(close, far);
      }
      if (!near.length) return null;
      // of what is in front, the average of the nearest few, so the brush glides and does not jump from point to point
      const out = { on: [0, 0], at: [0, 0, 0], face: [0, 0, 0] };
      let sum = 0;
      let z = 0;
      for (const [k, d, far] of near) {
        if (far > close + 0.16) continue;
        const w = 1 / (d * d + 0.00012);
        sum += w;
        const i = pick[k];
        out.on[0] += was.getX(i) * w;
        out.on[1] += was.getY(i) * w;
        z += was.getZ(i) * w;
        for (let c = 0; c < 3; c++) {
          out.at[c] += at[k * 3 + c] * w;
          out.face[c] += face[k * 3 + c] * w;
        }
      }
      for (const a of [out.on, out.at]) a.forEach((x, i) => (a[i] = x / sum));
      out.side = z > 0 ? 1 : 0;
      return out;
    }
    follow();
    return { reach, follow, under };
  }

  H.PLAYS.groom = (G) => {
    const { view, h } = G;
    const THREE = window.THREE;
    let me = null;
    let g = null;
    let skin = null;
    let tool = 'comb';
    let side = 0; // the side that is seen: 0 left, 1 right
    const hand = { x: 0, y: 0, down: false, was: null, wait: 0 };
    let hit = null;
    let still = 0;
    let doneFor = 0;
    let warned = 0;
    let seed = 1;
    let rub = 0;

    // ---------------------------------------------------------------- the two brushes
    const S = H.Shapes(view.arena.land);
    const P = H.PAINT;
    const tools = {};
    for (const [id, top, hair, deep] of [['comb', P.dark, P.black, 0.022], ['brush', P.brick, P.straw, 0.05]]) {
      const heap = S.heap();
      const half = 0.062;
      // an oval back with a strap over it, and bristles; y is away from the horse
      for (let i = 0; i < 9; i++) for (let j = 0; j < 5; j++) {
        const [a, b] = [((i - 4) / 4) * 0.088, ((j - 2) / 2) * 0.046];
        if ((a / 0.098) ** 2 + (b / 0.056) ** 2 < 1) S.tube(heap, [a, 0, b], [a * 1.03, deep, b * 1.03], id === 'comb' ? 0.0055 : 0.0085, [[hair, 1]], 5);
      }
      S.ball(heap, [0, deep + 0.012, 0], [0.105, 0.02, half], [top, 1], 0, 14);
      S.tube(heap, [-0.012, deep + 0.012, -half * 0.96], [-0.012, deep + 0.045, -0.02], 0.012, [[P.green, 1]], 6);
      S.tube(heap, [-0.012, deep + 0.045, -0.02], [-0.012, deep + 0.045, 0.02], 0.012, [[P.green, 1]], 6);
      S.tube(heap, [-0.012, deep + 0.045, 0.02], [-0.012, deep + 0.012, half * 0.96], 0.012, [[P.green, 1]], 6);
      const mesh = S.make('wood', heap, view.scene);
      mesh.visible = false;
      tools[id] = mesh;
    }
    view.paint.scenery(Object.values(tools));
    const puffs = S.spray('clod', 70, view.scene, (i) => [1, (i % 5) / 5]);
    view.paint.scenery([puffs.mesh]);

    // ---------------------------------------------------------------- the buttons
    const press = (label, id, fn) => h('button', { type: 'button', class: 'hh-tool', onclick: () => G.mode === 'ride' && fn() }, h('kbd', {}, id), h('strong', {}, label));
    const pickers = {
      comb: press('Curry comb', '1', () => take('comb')),
      brush: press('Soft brush', '2', () => take('brush')),
    };
    const take = (id) => {
      tool = id;
      for (const t in pickers) pickers[t].setAttribute('aria-pressed', String(t === id));
    };
    const over = press('Other side', '3', () => turn());
    const finish = press('Done', '4', () => end());

    const play = {
      hands: true, // no reins: the mouse works, not the keys
      paused: 'The horse does not mind waiting.',
      get g() { return g; },
      get side() { return side; },
      get tool() { return tool; },
      get hit() { return hit; },
      get down() { return hand.down; },
      again: () => ({ seed, fresh: true }),
      leave() {
        for (const t in tools) S.drop(tools[t]);
        S.drop(puffs.mesh);
        G.bench();
        for (const a of view.actors) a.mood = a.eyes = null;
      },
    };
    let start = null; // the horse as it was, to start again from
    play.begin = ({ horse, seed: s, fresh = false }) => {
      if (!fresh) {
        me = horse;
        start = { mud: me.mud, shine: me.shine };
        seed = s;
      }
      const coat = H.coatOf({ ...start, seed });
      side = 0;
      doneFor = still = warned = 0;
      hand.was = null;
      hand.down = false;
      const place = () => view.barn.stall(0).out;
      view.cast([{ id: me.id, genes: me.genes, seed: me.seed, age: me.age, tack: 'collar', x: place().x - 0.6, z: place().z, h: Math.PI / 2, coat: { data: coat } }]);
      const [actor] = view.actors;
      skin = surface(THREE, actor.rig);
      g = H.grooming({ ...me, ...start }, { seed, coat, reach: skin.reach });
      actor.rig.mud.needsUpdate = true;
      actor.mood = feel;
      camera();
      take('comb');
      G.sit({ scene: 'yard' });
      G.bench(pickers.comb, pickers.brush, over, finish);
    };
    const size = () => Math.max(0.62, view.rig.frame.height / 1.6);
    function camera() {
      const k = size();
      const { x, z } = view.horse.at;
      view.orbit = { at: [x, 0, z], far: 5.6 * k, up: 1.5 * k, turn: Math.PI, side: side ? -0.1 * k : 0.55 * k, look: 1.02 * k, swing: 0.03, low: 0.15, fov: 30 };
      view.cut = true;
    }
    /** Round to the other side of it: the horse is turned, so the yard stays behind it. */
    function turn() {
      if (doneFor) return;
      side = 1 - side;
      const { x, z } = view.horse.at;
      const [actor] = view.actors;
      actor.horse = window.HorseMoves.create({ bones: actor.rig.frame.bones, x, z, heading: side ? -Math.PI / 2 : Math.PI / 2, seed: actor.seed });
      view.settle(actor);
      camera();
      hand.was = null;
      still = 0;
    }
    /** The horse's mood, in its ears, head and eyes. */
    function feel(p) {
      const m = g.mood;
      const good = Math.max(0, m);
      const bad = Math.max(0, -m);
      p.ears = lerp(lerp(p.ears, -0.3, good), -1, Math.min(1, bad * 1.5));
      p.neck1 += -15 * good + 13 * bad;
      p.neck2 += -13 * good + 11 * bad;
      p.head += -5 * good + 9 * bad;
      p.dock += 5 * bad;
      p.whisk += Math.sin(view.time * 7) * 42 * Math.max(0, bad - 0.25);
      if (g.away) p.head += Math.sin(view.time * 17) * 6 * Math.min(1, g.away);
      view.actors[0].eyes = good > 0.35 ? (good - 0.35) * 1.05 : 0;
    }

    play.pointer = (kind, x, y) => {
      hand.x = x;
      hand.y = y;
      if (kind === 'down') {
        hand.down = true;
        hand.was = null;
      }
      if (kind === 'up') hand.down = false;
    };
    play.key = (code) => {
      const i = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(code);
      if (i === 0) take('comb');
      if (i === 1) take('brush');
      if (i === 2) turn();
      if (i === 3) end();
      if (code === 'Space') take(tool === 'comb' ? 'brush' : 'comb');
    };
    const X = new THREE.Vector3();
    const Y = new THREE.Vector3();
    const Z = new THREE.Vector3();
    const M = new THREE.Matrix4();
    play.step = (dt) => {
      const { horse } = view;
      Object.assign(horse.ask, { speed: 0, turn: 0, rest: g.mood > 0.3, graze: false, look: 0 });
      horse.step(dt);
      skin.follow();
      hit = skin.under(view.three, hand.x, hand.y);
      if (hit && hit.side !== side) hit = null;
      rub -= dt;
      if (hit && hand.down && !doneFor) {
        if (hand.was) {
          const v = g.stroke(side, hand.was, hit.on, tool, dt);
          still = v > 0.05 ? 0 : still + dt;
          if (v > 0.5 && rub < 0) {
            rub = 0.16;
            G.sound.brush(tool === 'comb' ? 1 : 0, v);
            for (let i = 0; i < 3; i++) puffs.throw([hit.at[0] + hit.face[0] * 0.03, hit.at[1], hit.at[2] + hit.face[2] * 0.03], [hit.face[0] * 0.7 + (Math.random() - 0.5), Math.random() * 0.8, hit.face[2] * 0.7 + (Math.random() - 0.5)], 0.004 + Math.random() * 0.006);
          }
        }
        hand.was = hit.on;
      } else {
        hand.was = null;
        still += dt;
      }
      g.step(dt);
      puffs.step(dt);
      if (g.changed) {
        g.changed = false;
        view.actors[0].rig.mud.needsUpdate = true;
      }
      for (const n of g.news.splice(0)) tell(n);
      // the brush lies on the coat, or hangs in the air beside the horse
      for (const t in tools) tools[t].visible = t === tool && !doneFor;
      const b = tools[tool];
      if (hit) {
        Y.fromArray(hit.face).normalize();
        X.set(0, 0, side ? 1 : -1).addScaledVector(Y, -Y.z * (side ? 1 : -1)).normalize();
        Z.crossVectors(X, Y);
        M.makeBasis(X, Y, Z);
        b.quaternion.setFromRotationMatrix(M);
        b.position.fromArray(hit.at).addScaledVector(Y, hand.down ? 0.004 : 0.05);
      } else {
        X.set(hand.x, hand.y, 0.5).unproject(view.three).sub(view.three.position).normalize();
        b.position.copy(view.three.position).addScaledVector(X, view.orbit.far - 0.45);
      }
      if (doneFor) doneFor += dt;
      else if (g.finished()) end();
      if (doneFor > 1.3) results();
    };
    function tell(n) {
      if (n.kind === 'found') {
        G.pop({ badge: '✓', title: `It loves ${H.PLACES[n.place].name}`, note: n.always ? 'Always has' : 'Today, anyway', tone: 'good' });
        G.sound.sigh();
        G.sound.mark(9);
      } else if (n.kind === 'cross') G.pop({ badge: '!', title: 'Ears back', note: n.why || 'Give it a moment', tone: 'poor' });
    }
    function end() {
      if (!doneFor) doneFor = 0.001;
    }

    const pct = (v) => `${Math.round(v * 100)}%`;
    play.readouts = (dt) => {
      if ((warned -= dt) > 0) return;
      warned = 0.12;
      const other = 1 - side;
      G.card({ name: me.name, way: `${side ? 'Right' : 'Left'} side ${pct(g.clean(side))} clean`, next: `${side ? 'Left' : 'Right'} side ${pct(g.clean(other))}. Loved places found: ${g.spots()} of 2` });
      const { help } = G.prefs;
      const { say, key } = G;
      const tap = G.touchy();
      if (doneFor) return say('done', 'There. Quite a sight');
      if (g.away) return say('away', 'Give it a moment');
      if (help === 'none') return say('');
      if (g.mood < -0.25) return say('cross', 'Its ears are going back');
      if (g.mood > 0.3 && hand.down && g.spots() < 2 && g.warm < 0.8) return say('warm', 'Its ears go soft. Somewhere near here');
      if (g.mood > 0.3 && hand.down && g.warm >= 0.8) return say('hot', 'There! Keep brushing');
      if (still > 2 && tool === 'comb' && g.clean(side) < 0.12) return say('start', tap ? 'Rub the mud off' : 'Hold the mouse button and rub the mud off');
      const left = side ? g.clean(1) : g.clean(0);
      if (tool === 'comb' && !muddy(side)) return say('soft', key('2'), 'The soft brush for dust and shine');
      if (left > 0.94 && g.gloss(side) > 0.8 && g.clean(other) < 0.9) return say('other', key('3'), 'This side is done');
      if (left > 0.9 && g.spots() < 2 && help === 'lots') return say('look', 'Brush about, and watch its ears for the place it loves');
      return say('');
    };
    /** Is there still mud that the comb is for? */
    let looked = [0, 0, true];
    function muddy(s) {
      if (looked[0] === s && g.time - looked[1] < 0.5) return looked[2];
      const { NX, NY, CELL } = H.COAT;
      let n = 0;
      for (let j = Math.ceil(0.76 / CELL); j < NY; j++) for (let i = 0; i < NX; i++) if (g.data[(s * NX * NY + j * NX + i) * 4] > 90) n++;
      looked = [s, g.time, n > 24];
      return looked[2];
    }

    function results() {
      const clean = (g.clean(0) + g.clean(1)) / 2;
      const found = g.loved.filter((l) => l.found);
      const always = found.find((l) => l.always);
      for (const t in tools) tools[t].visible = false;
      G.over({ quality: g.quality(), mud: g.left(), coat: g.data, likes: always && always.place }, {
        title: clean > 0.95 && found.length === 2 ? 'Fit for a show' : clean > 0.7 ? 'Much better' : 'A lick and a promise',
        content: h(
          'div',
          { class: 'hh-sheet' },
          h('p', { class: 'hh-total' }, h('b', {}, pct(clean)), h('span', {}, 'clean. ', h('br'), found.length ? `It loved having ${found.map((l) => H.PLACES[l.place].name).join(' and ')} brushed.` : 'You did not find the places it loves.')),
        ),
        buttons: [{ label: 'Again', primary: true, onClick: () => G.restart(play.again()) }],
      });
    }
    return play;
  };
})();
