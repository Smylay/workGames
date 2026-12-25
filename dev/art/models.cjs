// Takes the 3D models out of a game, posed, for the cover scripts beside this file. Development only.
//
//   node dev/art/models.cjs blackseam out/blackseam.json
//   node dev/art/models.cjs contrail out/contrail.json
//
// The file holds { models: { name: [{ pos, nor, uv, idx, ... }] }, ... }: triangles in the game's own space (y up).
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const [game, out] = process.argv.slice(2);

const TAKE = {
  // Every quad wears one 64 x 64 skin (lay). The skins come along as one tall picture, with what shines in its alpha.
  blackseam() {
    const { BS } = window.__blackseam;
    const THREE = window.THREE;
    const art = BS.art;
    const built = art.build();
    const layers = [];
    const layerOf = {};
    const add = (name, px) => {
      layerOf[name] = layers.length;
      layers.push(px);
    };
    for (let i = 1; i <= 16; i++) add(`w${i}`, built.walls[i]);
    for (let i = 1; i <= 10; i++) add(`f${i}`, built.flats[i]);
    for (const [name, px] of Object.entries(BS.paintSkins())) add(name, px);
    const M = BS.makeModels(THREE, layerOf);
    const mat = new THREE.MeshBasicMaterial();
    const round = (list, k) => Array.from(list, (v) => Math.round(v * k) / k);
    const bake = (o) => {
      o.updateMatrixWorld(true);
      const parts = [];
      o.traverse((m) => {
        if (!m.isMesh) return;
        const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
        const a = g.attributes;
        parts.push({ pos: round(a.position.array, 1e4), uv: round(a.uv.array, 1e4), lay: Array.from(a.lay.array), idx: Array.from(g.index.array) });
      });
      return parts;
    };
    /** turn: { part: [x, y, z] } in radians */
    const monster = (type, turn) => {
      const q = M.monster(type, mat);
      for (const [name, r] of Object.entries(turn)) q.P[name].rotation.set(...r);
      return bake(q.o);
    };
    const made = (dens, build) => {
      const s = new M.Shape(dens);
      build(s);
      const o = new THREE.Group();
      o.add(new THREE.Mesh(s.geometry(), mat));
      return bake(o);
    };
    const models = {
      lode: monster('motherlode', { armL: [-1.0, 0.1, -0.42], armR: [-2.55, 0, -0.3], legL: [-0.2, 0, -0.05], legR: [0.22, 0, 0.05], head: [0.16, -0.1, 0.06], body: [0.05, 0, 0.03] }),
      hollowA: monster('hollowed', { armL: [-1.4, 0, 0.1], armR: [-2.3, 0, 0], legL: [0.5, 0, 0], legR: [-0.5, 0, 0], body: [0.2, 0, 0], head: [0.1, 0, 0.2] }),
      hollowB: monster('hollowed', { armL: [-1.0, 0, -0.1], armR: [-0.9, 0, 0.2], legL: [-0.45, 0, 0], legR: [0.4, 0, 0], body: [0.12, 0, 0.1], head: [0, 0.3, -0.2] }),
      foreman: monster('foreman', { legL: [0.3, 0, 0], legR: [-0.3, 0, 0] }),
      gloamer: monster('gloamer', {}),
      // You, from behind: the hard hat, breathing set and orange jacket of the picture in the corner of the game.
      miner: made(2, (g) => {
        for (const s of [-1, 1]) {
          g.at(0.1 * s, 0.34, 0, s * 0.22, 0, s * 0.1, (q) => {
            q.box('coat', 0, -0.2, 0, 0.12, 0.2, 0.13, 0.15, 0.16);
            q.box('coat', 0, -0.32, 0, 0.11, 0.14, 0.12, 0.12, 0.13);
            q.box('leather', 0, -0.36, -0.02, 0.14, 0.1, 0.21, 0.13, 0.15);
          });
        }
        g.at(0, 0.32, 0, -0.08, 0, 0, (q) => {
          q.box('paint', 0, 0, 0, 0.34, 0.36, 0.22, 0.42, 0.25);
          q.box('leather', 0, 0.0, 0, 0.36, 0.05, 0.24);
          q.box('bone', 0, 0.12, 0, 0.375, 0.035, 0.238);
          q.box('bone', 0, 0.24, 0, 0.405, 0.035, 0.248);
          for (const s of [-1, 1]) {
            q.box('dark', 0.12 * s, 0.02, 0.115, 0.045, 0.34, 0.03);
            q.tube('brass', 'y', 0.065 * s, 0.05, 0.18, 0.055, 0.055, 0.25, 8);
            q.tube('dark', 'y', 0.065 * s, 0.3, 0.18, 0.03, 0.02, 0.04, 6);
          }
          q.box('steel', 0, 0.12, 0.2, 0.25, 0.04, 0.09);
          q.at(-0.21, 0.33, 0, 0.75, 0, -0.25, (a) => {
            a.box('paint', 0, -0.22, 0, 0.11, 0.24, 0.12, 0.14, 0.15);
            a.at(0, -0.2, 0, 0.75, 0, 0.35, (b) => {
              b.box('paint', 0, -0.22, 0, 0.09, 0.22, 0.1, 0.11, 0.12);
              b.box('leather', 0, -0.3, 0, 0.09, 0.09, 0.1);
            });
          });
          q.at(0.21, 0.33, 0, 0.35, 0, 0.35, (a) => {
            a.box('paint', 0, -0.22, 0, 0.11, 0.24, 0.12, 0.14, 0.15);
            a.at(0, -0.2, 0, 1.1, 0, -0.4, (b) => {
              b.box('paint', 0, -0.2, 0, 0.09, 0.2, 0.1, 0.11, 0.12);
              b.box('leather', 0, -0.28, 0, 0.09, 0.09, 0.1);
            });
          });
          // the scattergun, across the body and out to the left
          q.at(0.05, 0.1, -0.26, 0.1, 0.95, 0.12, (w) => {
            w.tube('steel', 'z', 0.02, 0, -0.56, 0.024, 0.024, 0.5, 8);
            w.tube('steel', 'z', -0.03, 0, -0.56, 0.024, 0.024, 0.5, 8);
            w.box('wood', 0, -0.06, -0.3, 0.07, 0.05, 0.2);
            w.box('iron', 0, -0.04, 0, 0.08, 0.09, 0.16);
            w.box('wood', 0, -0.09, 0.2, 0.05, 0.12, 0.24, 0.05, 0.22);
          });
        });
        g.at(0, 0.72, -0.05, 0.1, 0, 0, (q) => {
          q.box('dark', 0, 0, 0, 0.15, 0.16, 0.17, 0.19, 0.19);
          q.box('leather', 0, 0.05, 0.092, 0.17, 0.03, 0.015);
          q.box('gold', 0, 0.14, -0.015, 0.29, 0.025, 0.32);
          q.box('gold', 0, 0.16, 0, 0.25, 0.06, 0.27, 0.22, 0.24);
          q.box('gold', 0, 0.22, 0, 0.22, 0.05, 0.24, 0.12, 0.14);
          q.box('gold', 0, 0.165, 0, 0.035, 0.115, 0.28, 0.03, 0.16);
          q.box('dark', 0, 0.17, -0.14, 0.1, 0.07, 0.04);
          q.box('glowIce', 0, 0.18, -0.165, 0.07, 0.05, 0.02);
        });
      }),
    };
    const cv = document.createElement('canvas');
    cv.width = 64;
    cv.height = 64 * layers.length;
    const lit = document.createElement('canvas');
    lit.width = cv.width;
    lit.height = cv.height;
    const draw = (c, colour) => {
      const x = c.getContext('2d');
      const im = x.createImageData(c.width, c.height);
      layers.forEach((px, l) => px.forEach((p, i) => im.data.set(colour(p), (l * 4096 + i) * 4)));
      x.putImageData(im, 0, 0);
      return c.toDataURL('image/png');
    };
    const { PAL, EMISSIVE_FROM } = art;
    return {
      layerOf,
      skins: draw(cv, (p) => [PAL[p * 3], PAL[p * 3 + 1], PAL[p * 3 + 2], 255]),
      shine: draw(lit, (p) => (p >= EMISSIVE_FROM ? [255, 255, 255, 255] : [0, 0, 0, 255])),
      models,
    };
  },

  // Each piece has one colour, or a colour for every corner, and sometimes a painted decal.
  contrail() {
    const { fighterMesh, models: M, data } = window.__contrail;
    const round = (list, k) => Array.from(list, (v) => Math.round(v * k) / k);
    const bake = (o) => {
      o.updateMatrixWorld(true);
      const parts = [];
      o.traverse((m) => {
        if (!m.isMesh) return;
        const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
        const a = g.attributes;
        const mats = [].concat(m.material);
        parts.push({
          pos: round(a.position.array, 1e4),
          nor: a.normal ? round(a.normal.array, 1e4) : null,
          uv: a.uv ? round(a.uv.array, 1e4) : null,
          col: a.color ? round(a.color.array, 1e3) : null,
          colSize: a.color ? a.color.itemSize : 0,
          idx: g.index ? Array.from(g.index.array) : null,
          groups: g.groups,
          mats: mats.map((q) => ({
            type: q.type, colour: q.color && q.color.toArray(), glow: q.emissive && q.emissive.toArray(), glowK: q.emissiveIntensity, opacity: q.opacity, clear: q.transparent,
            flat: q.flatShading, map: q.map && q.map.image && q.map.image.toDataURL ? q.map.image.toDataURL('image/png') : null,
          })),
        });
      });
      return parts;
    };
    const models = {};
    for (const [id, af] of Object.entries(data.AIRFRAMES)) models[id] = bake(fighterMesh(af.color, af.accent, id));
    return { models };
  },
};

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(`file://${ROOT}/index.html?debug#/play/${game}`);
  await page.waitForFunction((g) => window[`__${g}`], game);
  const data = await page.evaluate(TAKE[game]);
  await browser.close();
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(data));
  console.log(out, Math.round(fs.statSync(out).size / 1024), 'KB:', Object.entries(data.models).map(([n, p]) => `${n} ${p.length}`).join(', '));
})();
