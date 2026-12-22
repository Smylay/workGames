// Photographs the menu covers for Apex Circuit and Fast Lane inside the real games, with the camera
// moved to a better spot. Development only.
//
//   node dev/covers/racers.cjs out/            writes out/apex-circuit.png and out/fast-lane.png
//   node dev/covers/racers.cjs out/ apex-circuit 1600 900
//
// Then turn them into the 1920x1080 WebP files the menu uses, for example with Pillow (quality 84).
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const [out = '.', only, W = 1920, H = 1080] = process.argv.slice(2);

// at / look: metres right of, above and ahead of the player's car. center: where the blur streams from.
const SHOTS = {
  'apex-circuit': {
    prefs: { setting: 'coast', view: 'chase', quality: 'high' },
    cam: { at: [-2.5, 0.62, 4.5], look: [0.95, 0.66, -0.6], fov: 58, roll: -0.1, blur: 0.15, lines: 0.6, center: [0.5, 0.56] },
    async stage(page) {
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => window.__apexCircuit.state === 'racing', null, { timeout: 60000 });
      await page.evaluate(() => {
        const A = window.__apexCircuit;
        // Where the sun is on the nose of the car.
        A.warp({ at: 1800, lateral: 0.6, kmh: 200, turn: 0.06 });
        // Rivals right behind, one on each side.
        [[-6.5, -3.2], [-9, 3.4], [-15, -0.5], [-21, 3], [-27, -3]].forEach(([back, lat], i) => {
          const ai = A.ais[i];
          ai.s += -(14 + i * 11) + back;
          ai.lateral = ai.lane = lat;
          ai.prevLateral = null;
        });
      });
    },
  },
  'fast-lane': {
    prefs: { map: 'neon', view: 'chase', quality: 'high' },
    cam: { at: [1.75, 0.95, -4.5], look: [-0.85, 0.95, 3], fov: 72, roll: 0.08, blur: 0.2, lines: 0.7, center: [0.5, 0.56] },
    async stage(page) {
      await page.evaluate(() => {
        const F = window.__fastLane;
        F.start('neon', { seed: 11, auto: true });
        F.setView('chase');
        F.simulate(9);
        F.run.speed = 62;
        // Squeezing between a lorry and a taxi.
        const put = (type, lane, ahead) => {
          const t = F.traffic.find((x) => x.type === type && !x.used);
          Object.assign(t, { used: true, s: F.run.s + ahead, lane, from: lane, t: 1, u: (lane - 2) * 3.5, bu: (lane - 2) * 3.5, v: 62, want: 62, target: 62 });
        };
        for (const t of F.traffic) if (Math.abs(t.s - F.run.s) < 40) t.s += 160;
        put('lorry', 2, 17);
        put('taxi', 0, 9);
        put('car', 3, 34);
        put('van', 1, 46);
      });
    },
  },
};

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  for (const [id, shot] of Object.entries(SHOTS)) {
    if (only && only !== id) continue;
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('pageerror', (e) => console.log('page error:', e.message));
    await page.goto(`file://${ROOT}/index.html?debug`);
    await page.evaluate(([id, prefs]) => {
      localStorage.setItem(`workgames:game:${id}:prefs`, JSON.stringify(prefs));
      // Wrap the shared renderer as it loads, so the camera can be moved just before each frame.
      let real;
      Object.defineProperty(window.WorkGames, 'ink', {
        configurable: true,
        get: () => real,
        set(v) {
          real = v;
          const create = v.create;
          v.create = (THREE, renderer) => {
            const ink = create(THREE, renderer);
            const heroes = new Set();
            const mat = ink.mat;
            ink.mat = (o) => {
              const m = mat(o);
              if (o && o.kind === 'hero' && o.vertexColors && !o.glow) heroes.add(m);
              return m;
            };
            const render = ink.render;
            ink.render = (scene, camera, opts) => {
              const cam = window.__cam;
              if (window.__still) return;
              if (!cam) return render(scene, camera, opts);
              let car = null;
              scene.updateMatrixWorld();
              scene.traverse((o) => !car && o.isMesh && heroes.has(o.material) && (car = o));
              const p = (v3) => car.localToWorld(new THREE.Vector3(v3[0], v3[1], -v3[2]));
              const at = p(cam.at);
              camera.position.copy(at);
              camera.up.set(0, 1, 0);
              camera.lookAt(p(cam.look));
              camera.rotateZ(cam.roll);
              camera.fov = cam.fov;
              camera.updateProjectionMatrix();
              render(scene, camera, { speed: 1, blur: cam.blur, lines: cam.lines, center: cam.center });
              window.__frames = (window.__frames || 0) + 1;
              if (window.__frames >= 2) window.__still = true;
            };
            return ink;
          };
        },
      });
      location.hash = `/play/${id}`;
    }, [id, shot.prefs]);
    await page.waitForSelector('.kit-overlay:not([hidden])', { timeout: 60000 });
    await shot.stage(page);
    await page.addStyleTag({ content: 'body * { visibility: hidden !important; } canvas.ac-canvas, canvas.fl-canvas { visibility: visible !important; }' });
    await page.setViewportSize({ width: +W, height: +H });
    await page.waitForTimeout(300);
    await page.evaluate((cam) => (window.__cam = cam), shot.cam);
    await page.waitForFunction(() => window.__still, null, { timeout: 60000 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(out, `${id}.png`) });
    console.log(id, 'done');
    await page.close();
  }
  await browser.close();
})();
