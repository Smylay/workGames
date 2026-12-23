// The painted world Brinkhold and Swarmbreak share: loads the picture atlases dev/art/brink.cjs makes and places them.
//   const pen = await WorkGames.brink.load({ shared: 'games/_shared/brink-atlas.js', brinkhold: '…' });
//   pen.z = 2;                                  device pixels per world unit, so far-off pictures use a small copy and stay smooth
//   pen.put(g, 'r.lab', x, y, alpha, scale);    the picture's origin goes to (x, y)
//   pen.turn(g, 'b.flak', x, y, angle, …);      the same, turned (and mirrored with flip)
(() => {
  /** A picture and its half, quarter and eighth-size copies. */
  async function decode(url) {
    const img = new Image();
    img.src = url;
    await img.decode();
    const out = [await createImageBitmap(img)];
    for (let k = 1; k < 4; k++) {
      const w = Math.max(1, Math.round(img.naturalWidth / 2 ** k));
      const hh = Math.max(1, Math.round(img.naturalHeight / 2 ** k));
      out.push(await createImageBitmap(out[k - 1], { resizeWidth: w, resizeHeight: hh, resizeQuality: 'high' }));
    }
    return out;
  }

  async function load(files) {
    const names = Object.keys(files);
    await Promise.all(names.map((n) => WorkGames.kit.script(files[n])));
    const frames = new Map();
    const all = [];
    await Promise.all(
      names.map(async (n) => {
        const A = WorkGames.brinkArt[n];
        const sheets = await Promise.all(A.images.map(decode));
        for (const s of sheets) all.push(...s);
        for (const id in A.frames) {
          const [i, x, y, w, hh, ax, ay, s, pins] = A.frames[id];
          // dx…dh: where the picture lies around its origin, in world units
          frames.set(id, { lv: sheets[i], x, y, w, h: hh, s, pins: pins || [], dx: -ax / s, dy: -ay / s, dw: w / s, dh: hh / s });
        }
      }),
    );

    const pen = {
      z: 1,
      has: (id) => frames.has(id),
      frame: (id) => frames.get(id),
      put(g, id, x, y, a = 1, k = 1, z = pen.z) {
        const f = frames.get(id);
        if (!f || a <= 0.004) return;
        const r = (z * k) / f.s;
        const lv = r > 0.6 ? 0 : r > 0.3 ? 1 : r > 0.15 ? 2 : 3;
        const im = f.lv[lv];
        const q = lv ? 1 / 2 ** lv : 1;
        if (a < 1) {
          const ga = g.globalAlpha;
          g.globalAlpha = ga * a;
          g.drawImage(im, f.x * q, f.y * q, f.w * q, f.h * q, x + f.dx * k, y + f.dy * k, f.dw * k, f.dh * k);
          g.globalAlpha = ga;
        } else g.drawImage(im, f.x * q, f.y * q, f.w * q, f.h * q, x + f.dx * k, y + f.dy * k, f.dw * k, f.dh * k);
      },
      turn(g, id, x, y, rot, a = 1, k = 1, flip = false, ox = 0, oy = 0, z = pen.z) {
        g.save();
        g.translate(x, y);
        if (rot) g.rotate(rot);
        if (flip) g.scale(-1, 1);
        pen.put(g, id, ox, oy, a, k, z);
        g.restore();
      },
      /** A picture on its own canvas, shrunk by k, for a game to tint or cut. */
      cut(id, k = 1) {
        const f = frames.get(id);
        const c = document.createElement('canvas');
        c.width = Math.ceil(f.w * k);
        c.height = Math.ceil(f.h * k);
        const lv = k > 0.6 ? 0 : k > 0.3 ? 1 : 2;
        const q = 1 / 2 ** lv;
        c.getContext('2d').drawImage(f.lv[lv], f.x * q, f.y * q, f.w * q, f.h * q, 0, 0, c.width, c.height);
        return c;
      },
      /** A puff of smoke r units in radius. tone: soot, dust or steam; n picks one of five. */
      puff: (g, tone, n, x, y, r, a, rot = 0) => pen.turn(g, `puff.${tone}.${n % 5}`, x, y, rot, a, r),
      /** A blast at t (0 to 1) through its life. */
      blast(g, n, t, x, y, r, rot = 0, a = 1) {
        if (t < 0 || t >= 1) return;
        pen.turn(g, `blast.${n % 2}.${Math.min(9, Math.floor(t * 10))}`, x, y, rot, a, r);
      },
      /** Fire along a floor: its foot runs from x to x + w at y. */
      flames(g, x, y, w, hh, t, seed = 0, a = 1) {
        const n = Math.max(1, Math.round(w / (hh * 1.1)));
        const f = frames.get('flame.0');
        const bw = (w / n) * 1.5;
        for (let i = 0; i < n; i++) {
          const q = Math.floor(t * 11 + i * 2.7 + seed) % 6;
          const up = hh * (0.75 + 0.25 * Math.sin(t * 7 + i * 1.9 + seed));
          const s = frames.get('flame.' + q);
          const lv = (pen.z * bw) / 2 / f.s > 0.6 ? 0 : 1;
          const m = 1 / 2 ** lv;
          const ga = g.globalAlpha;
          g.globalAlpha = ga * a;
          g.drawImage(s.lv[lv], s.x * m, s.y * m, s.w * m, s.h * m, x + ((i + 0.5) * w) / n - bw / 2, y - up, bw, up);
          g.globalAlpha = ga;
        }
      },
      /** Gives the pictures' memory back when the game closes. */
      free() {
        for (const b of all) b.close();
        frames.clear();
      },
    };
    return pen;
  }

  WorkGames.brink = { load };
})();
