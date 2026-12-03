// The shared GIF encoder (games/_shared/gif.js): Chromium's own decoder must read back
// exactly the frames we put in, including LZW table resets, sub-rectangles, transparency
// for unchanged pixels and merged duplicate frames.
const { run } = require('./harness.cjs');

run('gif-encoder', async (page) => {
  const result = await page.evaluate(async () => {
    await WorkGames.kit.script('games/_shared/gif.js');
    const W = 203;
    const H = 151;
    // 200 colours, each alone in its 5-bit bucket so the palette can hold them exactly.
    const colors = [];
    for (let i = 0; i < 200; i++) colors.push([(i % 8) * 32 + 4, (Math.floor(i / 8) % 5) * 48 + 12, Math.floor(i / 40) * 40 + 20]);
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const noise = () => {
      const d = new Uint8ClampedArray(W * H * 4);
      for (let p = 0; p < W * H; p++) {
        const c = colors[Math.floor(rand() * colors.length)];
        d.set([c[0], c[1], c[2], 255], p * 4);
      }
      return d;
    };
    const f0 = noise();
    const f1 = f0.slice();
    for (let y = 40; y < 47; y++) for (let x = 100; x < 110; x++) f1.set([...colors[3], 255], (y * W + x) * 4);
    const f2 = f1.slice();
    const f3 = noise();

    const pal = WorkGames.gif.palette();
    for (const f of [f0, f1, f3]) pal.add(f);
    const palette = pal.build(['#ff00ff', '#040c14']); // one seed absent from the frames, one present
    const enc = WorkGames.gif.encoder(W, H, palette);
    enc.add(f0, 5);
    enc.add(f1, 5);
    enc.add(f2, 5); // identical: should lengthen frame 1 instead of adding a frame
    enc.add(f3, 5);
    enc.hold(100);
    const blob = enc.finish();
    const buf = new Uint8Array(await blob.arrayBuffer());
    const header = String.fromCharCode(...buf.slice(0, 6));

    const img = new Image();
    img.src = URL.createObjectURL(blob);
    await img.decode();

    const out = { header, size: blob.size, type: blob.type, frames: enc.frames, paletteSize: palette.colors.length, imgW: img.naturalWidth, imgH: img.naturalHeight, decoded: null };
    if (typeof ImageDecoder === 'undefined') return out;
    const dec = new ImageDecoder({ data: buf, type: 'image/gif' });
    await dec.tracks.ready;
    const count = dec.tracks.selectedTrack.frameCount;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    const expect = [f0, f1, f3];
    const frames = [];
    for (let i = 0; i < count; i++) {
      const { image } = await dec.decode({ frameIndex: i });
      g.clearRect(0, 0, W, H);
      g.drawImage(image, 0, 0);
      const got = g.getImageData(0, 0, W, H).data;
      let bad = 0;
      const want = expect[i];
      if (want) for (let p = 0; p < got.length; p++) if (got[p] !== want[p]) bad++;
      frames.push({ duration: image.duration, bad: want ? bad : -1 });
      image.close();
    }
    out.decoded = { count, frames };
    return out;
  });
  console.log(JSON.stringify(result));
  const check = (ok, what) => {
    if (!ok) throw new Error(`${what}: ${JSON.stringify(result)}`);
  };
  check(result.header === 'GIF89a', 'header');
  check(result.type === 'image/gif', 'blob type');
  check(result.frames === 3, 'duplicate frame merged (3 frames)');
  check(result.paletteSize === 200, 'palette = the 200 frame colours: the absent seed is dropped, the present one not doubled');
  check(result.imgW === 203 && result.imgH === 151, 'an <img> decodes it at the right size');
  if (!result.decoded) {
    console.log('ImageDecoder not available: pixel check skipped');
    return;
  }
  check(result.decoded.count === 3, 'decoder sees 3 frames');
  check(result.decoded.frames.every((f) => f.bad === 0), 'every decoded pixel matches');
  const ms = result.decoded.frames.map((f) => Math.round(f.duration / 1000));
  check(ms[0] === 50 && ms[1] === 100 && ms[2] === 1050, `frame durations ${ms}`);
});
