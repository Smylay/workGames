// Hock and Hoof: the play for winning a foal's trust, seen through her eyes. The rules are in trust.js; this moves the
// camera and her hand, and puts the foal's feelings into its ears, head and tail.
(function () {
  'use strict';
  const H = (window.HockAndHoof = window.HockAndHoof || {});
  H.PLAYS = H.PLAYS || {};
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const WORDS = { ears: 'Its ears go back', head: 'Its head goes up', tail: 'Its tail is swishing' };

  H.PLAYS.trust = (G) => {
    const { view, h } = G;
    const THREE = window.THREE;
    const { STAGES } = H.Trust;
    let me = null;
    let mate = null;
    let seed = 1;
    let t = null;
    let told = 0;
    let lastSign = '';
    const drag = { on: false, x: 0, side: 0 };
    const press = { walk: 0, hand: false }; // the buttons on the screen
    const aim = new THREE.Vector3(); // what she looks at
    let tallEye = 1.5;
    let bob = 0;
    let lean = 0;
    let ended = 0;

    // ---------------------------------------------------------------- her hand: palm up, fingers together
    const S = H.Shapes(view.arena.land);
    const skin = [H.PAINT.skin, 1];
    const heap = S.heap();
    /** A smooth limb along x: [x, y, z, half height, half width] from one end to the other. */
    const limb = (rows, sides = 14) => {
      const o = heap.pos.length / 3;
      rows.forEach(([x, y, z, a, b], i) => {
        const [p, q] = [rows[Math.max(0, i - 1)], rows[Math.min(rows.length - 1, i + 1)]];
        const lean = ((p[3] + p[4] - q[3] - q[4]) / 2) / ((q[0] - p[0]) || 1); // how fast it thins
        for (let j = 0; j < sides; j++) {
          const g = (j / sides) * Math.PI * 2;
          const n = [lean, Math.cos(g) / a, Math.sin(g) / b];
          const l = Math.hypot(n[1], n[2]);
          const m = Math.hypot(lean, 1);
          heap.pos.push(x, y + Math.cos(g) * a, z + Math.sin(g) * b);
          heap.nor.push(lean / m, n[1] / l / m, n[2] / l / m);
          heap.form.push(...skin);
          if (!i) continue;
          const [c, d] = [o + (i - 1) * sides + j, o + (i - 1) * sides + ((j + 1) % sides)];
          heap.idx.push(c, d, c + sides, d, d + sides, c + sides);
        }
      });
    };
    // elbow, forearm, wrist, palm and the start of the fingers in one piece
    limb([
      [-0.66, -0.012, 0.03, 0.05, 0.05], [-0.5, -0.008, 0.024, 0.047, 0.048], [-0.38, -0.004, 0.018, 0.043, 0.046], [-0.26, 0, 0.01, 0.034, 0.039], [-0.17, 0, 0.004, 0.026, 0.031],
      [-0.11, 0, 0, 0.021, 0.027], [-0.075, 0, 0, 0.02, 0.028], [-0.045, 0, -0.001, 0.02, 0.036], [-0.01, 0, 0, 0.017, 0.042], [0.03, 0, 0, 0.0135, 0.042], [0.05, 0.001, 0, 0.009, 0.038],
    ]);
    [[-0.031, 0.1], [-0.0105, 0.113], [0.0105, 0.108], [0.0305, 0.088]].forEach(([z, l], i) => {
      const r = i === 3 ? 0.0078 : 0.009;
      S.tube(heap, [0.034, 0, z], [l - 0.022, 0.005, z * 1.03], r, [skin], 8);
      S.tube(heap, [l - 0.024, 0.005, z * 1.03], [l + 0.004, 0.013, z * 1.03], r * 0.93, [skin], 8);
      S.ball(heap, [l + 0.004, 0.013, z * 1.03], [r * 0.93, r * 0.93, r * 0.93], skin, 0, 8);
    });
    S.ball(heap, [-0.026, 0.004, -0.032], [0.04, 0.016, 0.018], skin, 0, 10);
    S.tube(heap, [-0.005, 0.007, -0.043], [0.036, 0.014, -0.06], 0.0102, [skin], 8);
    S.ball(heap, [0.036, 0.014, -0.06], [0.0102, 0.0102, 0.0102], skin, 0, 8);
    const hand = S.make('wood', heap, view.scene);
    view.paint.scenery([hand]);
    hand.visible = false;
    let out = 0; // how far it is held out

    // ---------------------------------------------------------------- the buttons
    const holder = (label, key, on, off) => {
      const el = h('button', { type: 'button', class: 'hh-tool' }, h('kbd', {}, key), h('strong', {}, label));
      el.addEventListener('pointerdown', (e) => (el.setPointerCapture(e.pointerId), on()));
      for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(end, off);
      return el;
    };
    const closer = holder('Closer', '↑', () => (press.walk = 1), () => (press.walk = 0));
    const back = holder('Back', '↓', () => (press.walk = -1), () => (press.walk = 0));
    const offer = holder('Hold out a hand', 'Space', () => (press.hand = true), () => (press.hand = false));

    const play = {
      hands: true,
      space: true,
      paused: 'It will wait.',
      get t() { return t; },
      again: () => ({ again: true }),
      leave() {
        S.drop(hand);
        G.bench();
        for (const a of view.actors) a.mood = a.eyes = null;
      },
      /** Where the camera goes for the sheet at the end. */
      after() {
        hand.visible = false;
        const { x, z, heading } = view.horse.at;
        const k = view.rig.frame.height / 1.6;
        return { at: [x, 0, z], far: 7.6 * k + 1.2, up: 1.4, turn: -heading + (Math.sin(heading) > 0 ? 1.25 : -1.25), side: 1.75, look: 0.95 * k, swing: 0.08, low: 2.2, glide: 2 };
      },
    };
    play.begin = ({ foal, other = null, seed: s, again = false }) => {
      if (!again) {
        me = foal;
        mate = other;
        seed = s;
      }
      const { FIELD } = H.Trust;
      const rnd = H.dice(seed * 13 + 1);
      const turn = rnd() * Math.PI * 2;
      const dam = { x: FIELD.x + 4.6, z: FIELD.z + 4.4, h: rnd() * 6 };
      const part = (x, at) => ({ id: x.id, genes: x.genes, seed: x.seed, age: x.age, tack: 'collar', x: at.x, z: at.z, h: at.h, coat: x.coat });
      view.cast([part(me, { x: FIELD.x, z: FIELD.z, h: turn }), ...(mate ? [part(mate, dam)] : [])]);
      const [actor] = view.actors;
      actor.mood = feel;
      t = H.trusting(view.horse, me, { seed, tall: actor.rig.frame.height / 1.6, dam: mate && dam });
      told = out = bob = lean = ended = 0;
      tallEye = 1.52;
      lastSign = '';
      drag.on = press.hand = false;
      drag.side = press.walk = 0;
      aim.set(view.horse.at.x, 0.7, view.horse.at.z);
      G.sit({ scene: 'yard' });
      G.bench(closer, back, offer);
      look(1);
      view.cut = true;
    };

    /** The foal's feelings, in its pose. */
    function feel(p) {
      const { ears, head, tail } = t.signs;
      const hers = t.doing === 'follow' || t.doing === 'touch';
      const keen = t.doing === 'come' || t.doing === 'sniff' ? 1 : 0;
      const up = t.doing === 'watch' || t.doing === 'jolt' ? 1 : 0;
      p.ears = lerp(lerp(p.ears, hers ? -0.25 : 1, Math.max(keen, up, hers ? 1 : 0)), -1, ears);
      p.neck1 += 7 * up + 20 * head - 14 * keen - (t.doing === 'touch' ? 12 : 0);
      p.neck2 += 5 * up + 16 * head - 10 * keen - (t.doing === 'touch' ? 9 : 0);
      p.head += 3 * up + 12 * head + 12 * keen;
      if (t.doing === 'sniff') p.head += Math.sin(view.time * 11) * 2.2;
      p.dock += 16 * tail;
      p.whisk += Math.sin(view.time * 8) * 46 * tail;
      view.actors[0].eyes = t.doing === 'touch' ? 0.62 : 0;
    }

    // ---------------------------------------------------------------- through her eyes
    const v = new THREE.Vector3();
    const headOf = () => v.copy(view.rig.at.head).applyMatrix4(view.rig.group.matrixWorld);
    /** The side of the foal she is on: 1 its right, -1 its left. */
    const side = () => {
      const { x, z, heading } = view.horse.at;
      return Math.sign((t.you.x - x) * Math.sin(heading) + (t.you.z - z) * Math.cos(heading)) || 1;
    };
    const touching = () => t.hand && (t.doing === 'touch' || (t.reached >= 3 && t.doing === 'follow' && t.gap().nose < 0.8));
    function look(dt) {
      const g = t.gap();
      const close = clamp((3.6 - g.body) / 2.2);
      const face = headOf();
      const { x, z } = view.horse.at;
      const k = view.rig.frame.height / 1.6;
      // the whole foal from far off, its face from near by
      const want = [lerp(x, face.x, close * 0.7), lerp(0.72 * k, face.y - 0.12 * k, close), lerp(z, face.z, close * 0.7)];
      const e = 1 - Math.exp(-dt * 5);
      aim.set(lerp(aim.x, want[0], e), lerp(aim.y, want[1], e), lerp(aim.z, want[2], e));
      // near a small foal she crouches
      tallEye = lerp(tallEye, lerp(1.52, Math.max(1.02, 1.36 * k), close), 1 - Math.exp(-dt * 2.4));
      const [dx, dz] = [t.you.x - aim.x, t.you.z - aim.z];
      // scratching its neck, she leans to one side to see what she is doing
      const { heading } = view.horse.at;
      const way = Math.atan2(dz, dx);
      const near = side();
      lean = lerp(lean, touching() ? near * Math.sign(Math.cos(way + heading)) * 0.6 : 0, 1 - Math.exp(-dt * 2));
      view.orbit = { at: [aim.x, 0, aim.z], far: Math.max(0.35, Math.hypot(dx, dz)), up: tallEye + Math.sin(bob * 7) * 0.012, turn: way + lean, side: 0, look: aim.y, swing: 0, low: 0, fov: lerp(40, 56, close) };
    }
    const X = new THREE.Vector3();
    const Y = new THREE.Vector3();
    const Z = new THREE.Vector3();
    const M = new THREE.Matrix4();
    const at = new THREE.Vector3();
    /** Her hand: beside her until it is held out, then towards the foal's nose, or its neck once it lets her. */
    function reach(dt) {
      out = lerp(out, t.hand ? 1 : 0, 1 - Math.exp(-dt * 5));
      hand.visible = out > 0.03;
      if (!hand.visible) return;
      const cam = view.three;
      cam.updateMatrixWorld();
      const { rig } = view;
      const g = t.gap();
      const touch = touching();
      const k = rig.frame.height / 1.6;
      const shoulder = v.set(0.24, -0.46, 0.02).applyMatrix4(cam.matrixWorld).clone();
      if (touch) {
        // the side of the neck that is nearer to her
        const near = side();
        at.copy(rig.at.neck2).lerp(rig.at.head, 0.25);
        at.z += near * 0.085 * k;
        at.y -= 0.03 * k;
      } else {
        rig.carry('head', v.fromArray(rig.anchors.muzzle), at);
        at.y -= 0.055 * k;
      }
      at.applyMatrix4(rig.group.matrixWorld);
      at.addScaledVector(X.copy(at).sub(shoulder).normalize(), touch ? -0.05 : -0.09); // its fingers get there, not its palm
      // no longer than an arm
      X.copy(at).sub(cam.position);
      if (X.length() > 0.84) at.copy(cam.position).addScaledVector(X.normalize(), 0.84);
      const free = v.set(0.13, -0.24 - (1 - out) * 0.4, -0.62).applyMatrix4(cam.matrixWorld);
      const w = clamp((1.3 - g.nose) / 0.5) * out;
      hand.position.lerpVectors(free, at, w * w * (3 - 2 * w));
      if (touch) hand.position.y += Math.sin(view.time * 6) * 0.018 * w;
      // the arm comes from her right shoulder, which is below the picture
      X.copy(hand.position).sub(shoulder).normalize();
      Y.set(0, 1, 0).addScaledVector(X, -X.y).normalize();
      Z.crossVectors(X, Y);
      hand.quaternion.setFromRotationMatrix(M.makeBasis(X, Y, Z));
    }

    play.pointer = (kind, x) => {
      if (kind === 'down') Object.assign(drag, { on: true, x });
      if (kind === 'move' && drag.on) drag.side = Math.abs(x - drag.x) > 0.06 ? Math.sign(x - drag.x) : 0;
      if (kind === 'up') Object.assign(drag, { on: false, side: 0 });
    };
    play.step = (dt, { steer = 0, walk = 0, space = false } = {}) => {
      const did = { walk: walk || press.walk, side: -steer || drag.side, hand: space || press.hand };
      const was = { ...t.you };
      t.step(dt, did);
      const moved = Math.hypot(t.you.x - was.x, t.you.z - was.z) / dt;
      if (moved > 0.2) {
        const step = Math.floor((bob * 7) / Math.PI);
        bob += dt;
        if (Math.floor((bob * 7) / Math.PI) !== step) G.sound.step();
      }
      view.actors.forEach(({ horse }, i) => {
        if (i) Object.assign(horse.ask, { speed: 0, turn: 0, rest: false, graze: t.doing !== 'called' && t.time % 23 > 3, look: 0 });
        horse.step(dt);
      });
      look(dt);
      reach(dt);
      for (const n of t.news.splice(0)) tell(n);
      if (t.over && !ended) ended = 0.001;
      if (ended && (ended += dt) > 0.9) results();
    };
    function tell({ kind }) {
      const i = STAGES.findIndex((s) => s.id === kind);
      if (i >= 0) {
        G.pop({ badge: '✓', title: STAGES[i].done, note: i >= t.aim ? 'That is enough for today' : i ? '' : 'Now a hand', tone: 'good' });
        G.sound.mark(i > 1 ? 10 : 9);
      }
      if (kind === 'off') {
        G.pop({ badge: '!', title: 'Off it goes', note: 'It will come round. Give it a moment', tone: 'poor' });
        G.sound.snort();
      }
      if (kind === 'jolt') {
        G.pop({ badge: '?', title: 'What was that?', note: 'Something in the hedge. Stand still', tone: 'fair' });
        G.sound.rustle();
      }
      if (kind === 'called') {
        G.pop({ badge: '♪', title: mate ? `${mate.name} is calling` : 'Time to eat', note: 'That is all for today', tone: 'fair' });
        G.sound.call();
      }
    }

    play.readouts = (dt) => {
      if ((told -= dt) > 0) return;
      told = 0.1;
      G.card({ name: me.name, way: `Today: ${STAGES[t.aim].name}`, next: t.reached > t.aim ? 'Done' : t.reached ? `So far: ${STAGES[t.reached - 1].done[0].toLowerCase()}${STAGES[t.reached - 1].done.slice(1)}` : '' });
      const { help } = G.prefs;
      const { say, key } = G;
      const tap = G.touchy();
      const g = t.gap();
      const words = help === 'lots' || (help !== 'none' && (G.teach || !me.learnt)); // until it knows her, and she knows it
      const sign = t.first && t.signs[t.first] > 0.15 ? t.first : '';
      if (t.over || t.doing === 'off' || t.doing === 'called') return say('');
      if (sign && words) return say(`sign${sign}`, `${WORDS[sign]}. Stand still, or step back`);
      if (help === 'none') return say('');
      if (t.reached >= 3) return say('lead', tap ? 'Hold Back and the hand: it comes with you' : [key('↓'), key('Space')], tap ? '' : 'together: walk back with your hand out, and it comes with you');
      if (t.doing === 'come') return say('come', 'It is coming to you. Do not move');
      if (t.doing === 'sniff') return say('sniff', 'Keep still');
      if (t.reached === 2 && g.body > 0.95) return say('touch', 'A little closer, hand out');
      if (g.body < 4.2 && !t.hand && t.fear < 0.3) return say('hand', tap ? 'Hold out a hand' : [key('Space')], tap ? '' : 'Hold out a hand');
      if (words && t.time < 9) return say('start', tap ? 'Hold Closer to walk up to it' : [key('↑')], tap ? '' : 'Hold to walk up to it. Watch its ears, head and tail');
      if (words && g.body < t.bubble + 1.4 && t.fear < 0.3) return say('wait', 'Wait here a little. It has to get used to you');
      return say('');
    };

    function results() {
      const n = t.reached;
      const known = me.stranger ? 0 : me.learnt || 0; // what it had done before today
      const best = Math.max(known, n);
      const how = t.spooks ? `It trotted off ${t.spooks === 1 ? 'once' : `${t.spooks} times`}.` : t.worry > 6 ? 'It was uneasy for a while, but it stayed.' : 'It was never worried for long.';
      G.over({ quality: t.quality(), reached: n }, {
        title: n > t.aim ? STAGES[n - 1].done : n ? 'Getting to know you' : 'Not today',
        content: h(
          'div',
          { class: 'hh-sheet' },
          h('p', { class: 'hh-total' }, h('span', {}, n > t.aim ? how : `${how} There is always another day.`)),
          h('ol', { class: 'hh-ladder' }, STAGES.map((s, i) => h('li', { class: i < best ? 'is-done' : i === best ? 'is-next' : '' }, h('b', {}, i < best ? '✓' : ''), s.done, i < n && i >= known && !me.stranger ? h('em', {}, 'for the first time') : ''))),
        ),
        buttons: [{ label: 'Again', primary: true, onClick: () => G.restart(play.again()) }],
      });
    }
    return play;
  };
})();
