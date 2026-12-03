// Animated GIF encoder (GIF89a) in plain JavaScript, so games can export replays offline.
// Load it with `await WorkGames.kit.script('games/_shared/gif.js')`.
//
//   const pal = WorkGames.gif.palette();
//   pal.add(rgba);                     // sample some frames (RGBA bytes from getImageData)
//   const palette = pal.build(seeds);  // up to 255 colours; seeds ('#rrggbb') are kept if they appear
//   const enc = WorkGames.gif.encoder(width, height, palette);
//   enc.add(rgba, delayCs);            // every frame, delay in hundredths of a second
//   const blob = enc.finish();         // image/gif Blob
//
// Frames after the first store only the rectangle that changed, with unchanged pixels
// transparent, and frames identical to the one before just lengthen its delay.
(function () {
  'use strict';
  const WG = window.WorkGames || (window.WorkGames = {});
  const BUCKETS = 32768; // 5 bits per channel
  const TRANSPARENT = 255; // palette index kept free for "unchanged"
  const bucketOf = (r, g, b) => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);

  function hexRgb(color) {
    if (Array.isArray(color)) return color;
    const v = parseInt(String(color).replace('#', '').slice(0, 6), 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }

  /** Counts colours across sampled frames, then picks a palette: seeds first, then the commonest. */
  function palette() {
    const count = new Float64Array(BUCKETS);
    const sum = new Float64Array(BUCKETS * 3);
    return {
      add(rgba, step = 1) {
        const stride = 4 * Math.max(1, step | 0);
        for (let i = 0; i < rgba.length; i += stride) {
          const k = bucketOf(rgba[i], rgba[i + 1], rgba[i + 2]);
          count[k] += 1;
          sum[k * 3] += rgba[i];
          sum[k * 3 + 1] += rgba[i + 1];
          sum[k * 3 + 2] += rgba[i + 2];
        }
      },
      build(seeds = []) {
        const colors = [];
        const used = new Set();
        for (const seed of seeds) {
          const c = hexRgb(seed);
          const k = bucketOf(c[0], c[1], c[2]);
          if (!count[k] || used.has(k)) continue; // only colours the frames actually use
          used.add(k);
          colors.push(c);
          if (colors.length === 255) break;
        }
        const order = [];
        for (let k = 0; k < BUCKETS; k++) if (count[k] && !used.has(k)) order.push(k);
        order.sort((a, b) => count[b] - count[a]);
        for (const k of order) {
          if (colors.length === 255) break;
          colors.push([0, 1, 2].map((c) => Math.round(sum[k * 3 + c] / count[k])));
        }
        if (!colors.length) colors.push([0, 0, 0]);
        // Nearest palette entry for every bucket (also ones the samples missed).
        const lookup = new Uint8Array(BUCKETS);
        const n = colors.length;
        const pr = new Int32Array(n);
        const pg = new Int32Array(n);
        const pb = new Int32Array(n);
        colors.forEach(([r, g, b], i) => ((pr[i] = r), (pg[i] = g), (pb[i] = b)));
        for (let k = 0; k < BUCKETS; k++) {
          const r = count[k] ? sum[k * 3] / count[k] : ((k >> 10) << 3) + 4;
          const g = count[k] ? sum[k * 3 + 1] / count[k] : (((k >> 5) & 31) << 3) + 4;
          const b = count[k] ? sum[k * 3 + 2] / count[k] : ((k & 31) << 3) + 4;
          let best = 0;
          let bestD = Infinity;
          for (let i = 0; i < n; i++) {
            const dr = r - pr[i];
            const dg = g - pg[i];
            const db = b - pb[i];
            const d = 3 * dr * dr + 4 * dg * dg + 2 * db * db;
            if (d < bestD) {
              bestD = d;
              best = i;
            }
          }
          lookup[k] = best;
        }
        return { colors, lookup };
      },
    };
  }

  /** A growable byte buffer. */
  function bytes(capacity = 1 << 16) {
    let buf = new Uint8Array(capacity);
    let len = 0;
    const need = (n) => {
      if (len + n <= buf.length) return;
      const next = new Uint8Array(Math.max(buf.length * 2, len + n));
      next.set(buf.subarray(0, len));
      buf = next;
    };
    return {
      byte(b) {
        need(1);
        buf[len++] = b;
      },
      word(w) {
        need(2);
        buf[len++] = w & 255;
        buf[len++] = (w >> 8) & 255;
      },
      all(arr) {
        need(arr.length);
        buf.set(arr, len);
        len += arr.length;
      },
      text(s) {
        for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i));
      },
      out() {
        return buf.slice(0, len);
      },
    };
  }

  /** LZW-compress palette indices into GIF image data sub-blocks. */
  function lzw(out, indices, minCode) {
    out.byte(minCode);
    const clearCode = 1 << minCode;
    const eoi = clearCode + 1;
    let codeSize = minCode + 1;
    let next = eoi + 1;
    const table = new Map();
    let cur = 0;
    let bits = 0;
    const block = new Uint8Array(255);
    let fill = 0;
    const putByte = (b) => {
      block[fill++] = b;
      if (fill === 255) {
        out.byte(255);
        out.all(block);
        fill = 0;
      }
    };
    const emit = (code) => {
      cur |= code << bits;
      bits += codeSize;
      while (bits >= 8) {
        putByte(cur & 255);
        cur >>>= 8;
        bits -= 8;
      }
    };
    emit(clearCode);
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = (prefix << 8) | k;
      const code = table.get(key);
      if (code !== undefined) {
        prefix = code;
        continue;
      }
      emit(prefix);
      if (next === 4096) {
        emit(clearCode);
        table.clear();
        next = eoi + 1;
        codeSize = minCode + 1;
      } else {
        if (next >= 1 << codeSize) codeSize++;
        table.set(key, next++);
      }
      prefix = k;
    }
    emit(prefix);
    emit(eoi);
    if (bits > 0) putByte(cur & 255);
    if (fill) {
      out.byte(fill);
      out.all(block.subarray(0, fill));
    }
    out.byte(0);
  }

  function encoder(width, height, { colors, lookup }, { loop = 0 } = {}) {
    const chunks = [];
    const head = bytes(1024);
    head.text('GIF89a');
    head.word(width);
    head.word(height);
    head.byte(0xf7); // global colour table of 256 entries, 8-bit colour resolution
    head.byte(0); // background colour index
    head.byte(0); // square pixels
    for (let i = 0; i < 256; i++) {
      const c = colors[i] || [0, 0, 0];
      head.byte(c[0]);
      head.byte(c[1]);
      head.byte(c[2]);
    }
    // Loop forever (or `loop` times).
    head.byte(0x21);
    head.byte(0xff);
    head.byte(11);
    head.text('NETSCAPE2.0');
    head.byte(3);
    head.byte(1);
    head.word(loop);
    head.byte(0);
    chunks.push(head.out());

    const shown = new Uint8Array(width * height); // palette index of every pixel on screen now
    const idx = new Uint8Array(width * height); // the frame being added
    let frames = 0;
    let pending = null; // the last frame, written once we know how long it stays

    function write(f) {
      const out = bytes(f.data.length + 64);
      out.byte(0x21);
      out.byte(0xf9);
      out.byte(4);
      out.byte((1 << 2) | (f.transparent ? 1 : 0)); // disposal 1: leave in place
      out.word(Math.min(65535, Math.max(0, Math.round(f.delay))));
      out.byte(f.transparent ? TRANSPARENT : 0);
      out.byte(0);
      out.byte(0x2c);
      out.word(f.x);
      out.word(f.y);
      out.word(f.w);
      out.word(f.h);
      out.byte(0);
      lzw(out, f.data, 8);
      chunks.push(out.out());
      frames += 1;
    }

    return {
      get frames() {
        return frames + (pending ? 1 : 0);
      },
      /** Add a frame of RGBA bytes (width × height × 4), shown for delayCs hundredths of a second. */
      add(rgba, delayCs) {
        const n = width * height;
        if (!pending) {
          for (let p = 0, i = 0; p < n; p++, i += 4) shown[p] = lookup[bucketOf(rgba[i], rgba[i + 1], rgba[i + 2])];
          pending = { x: 0, y: 0, w: width, h: height, data: shown.slice(), transparent: false, delay: delayCs };
          return;
        }
        let x0 = width;
        let y0 = height;
        let x1 = -1;
        let y1 = -1;
        for (let y = 0, p = 0, i = 0; y < height; y++) {
          for (let x = 0; x < width; x++, p++, i += 4) {
            const v = lookup[bucketOf(rgba[i], rgba[i + 1], rgba[i + 2])];
            idx[p] = v;
            if (v !== shown[p]) {
              if (x < x0) x0 = x;
              if (x > x1) x1 = x;
              if (y < y0) y0 = y;
              y1 = y;
            }
          }
        }
        if (x1 < 0) {
          pending.delay += delayCs; // nothing changed: keep the last frame up longer
          return;
        }
        write(pending);
        const w = x1 - x0 + 1;
        const h = y1 - y0 + 1;
        const data = new Uint8Array(w * h);
        for (let y = 0; y < h; y++) {
          const row = (y0 + y) * width + x0;
          for (let x = 0; x < w; x++) {
            const v = idx[row + x];
            if (v === shown[row + x]) data[y * w + x] = TRANSPARENT;
            else data[y * w + x] = shown[row + x] = v;
          }
        }
        pending = { x: x0, y: y0, w, h, data, transparent: true, delay: delayCs };
      },
      /** Add time to the last frame (a pause at the end, say). */
      hold(delayCs) {
        if (pending) pending.delay += delayCs;
      },
      finish() {
        if (pending) write(pending);
        pending = null;
        chunks.push(new Uint8Array([0x3b]));
        return new Blob(chunks, { type: 'image/gif' });
      },
    };
  }

  WG.gif = { palette, encoder };
})();
