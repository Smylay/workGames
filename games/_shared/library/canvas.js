// The asset library: drawing on a 2D canvas. Shapes to fill or stroke, gradients from a list of colours, text that fits,
// textures as canvases and patterns, and sprite sheets. Needs a page; needs core.js and textures.js.
//
//   const { canvas, ctx } = L.canvas(64, 64);
//   L.path.star(ctx, 32, 32, 5, 28, 12); ctx.fillStyle = L.draw.radial(ctx, 32, 28, 30, ['#fff4b0', '#e8a020']); ctx.fill();
//   const sheet = L.sheet({ coin: canvas, gem: other });     // one picture, and where each sprite is on it
//   sheet.draw(view.ctx, 'coin', x, y, { scale: 2, turn: 0.3 });
//
// L.path.* only make a path (on a context they call beginPath first): fill it, stroke it or clip to it yourself. They
// also draw into a Path2D, to keep a shape and use it again: const p = new Path2D(); L.path.star(p, …); ctx.fill(p).
// Angles are radians, 0 pointing right, growing clockwise on screen, as a canvas counts them.
(function () {
  'use strict';
  const L = (typeof window !== 'undefined' ? window : globalThis).WorkGames.library;
  const { TAU } = L;

  /** A new canvas and its 2D context: { canvas, ctx }. */
  function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return { canvas: c, ctx: c.getContext('2d') };
  }

  /** A canvas drawn with fn(ctx, w, h): a quick way to make a sprite once. */
  function sprite(w, h, fn) {
    const { canvas: c, ctx } = canvas(w, h);
    fn(ctx, c.width, c.height);
    return c;
  }

  /** A texture (textures.js) as a canvas. */
  function toCanvas(tex) {
    const { canvas: c, ctx } = canvas(tex.w, tex.h);
    const img = ctx.createImageData(tex.w, tex.h);
    img.data.set(tex.data);
    ctx.putImageData(img, 0, 0);
    return c;
  }

  /** A repeating fill from a texture or canvas: ctx.fillStyle = L.pattern(ctx, tex, { scale: 0.5 }). */
  function pattern(ctx, src, o = {}) {
    const img = src.data ? toCanvas(src) : src;
    const p = ctx.createPattern(img, 'repeat');
    if (o.scale && p.setTransform && typeof DOMMatrix !== 'undefined') p.setTransform(new DOMMatrix().scale(o.scale));
    return p;
  }

  // ---------------------------------------------------------------- paths
  const begin = (ctx) => ctx.beginPath && ctx.beginPath();
  const path = {
    /** A rectangle with round corners; r is a number or [top-left, top-right, bottom-right, bottom-left]. */
    roundRect(ctx, x, y, w, h, r = 8) {
      const [a, b, c, d] = (Array.isArray(r) ? r : [r, r, r, r]).map((k) => Math.max(0, Math.min(k, w / 2, h / 2)));
      begin(ctx);
      ctx.moveTo(x + a, y);
      ctx.arcTo(x + w, y, x + w, y + h, b);
      ctx.arcTo(x + w, y + h, x, y + h, c);
      ctx.arcTo(x, y + h, x, y, d);
      ctx.arcTo(x, y, x + w, y, a);
      ctx.closePath();
    },
    /** A regular polygon with `sides` corners, r to each corner. */
    polygon(ctx, x, y, sides, r, turn = -Math.PI / 2) {
      begin(ctx);
      for (let i = 0; i < sides; i++) {
        const a = turn + (i / sides) * TAU;
        ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
      ctx.closePath();
    },
    /** A star with `points` points between radii outer and inner. */
    star(ctx, x, y, points, outer, inner, turn = -Math.PI / 2) {
      begin(ctx);
      for (let i = 0; i < points * 2; i++) {
        const a = turn + (i / (points * 2)) * TAU;
        const r = i % 2 ? inner : outer;
        ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
      ctx.closePath();
    },
    /** A cog: teeth around radius r, each `depth` deep, with a hole of radius hole (0 for none; fill with 'evenodd'). */
    gear(ctx, x, y, teeth, r, depth = r * 0.18, hole = r * 0.3, turn = 0) {
      begin(ctx);
      const steps = teeth * 4;
      for (let i = 0; i <= steps; i++) {
        const a = turn + (i / steps) * TAU;
        const k = i % 4;
        const rr = k === 1 || k === 2 ? r : r - depth;
        const lean = (k === 1 ? -1 : k === 2 ? 1 : 0) * (TAU / steps) * 0.25;
        ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a + lean) * rr, y + Math.sin(a + lean) * rr);
      }
      ctx.closePath();
      if (hole > 0) {
        ctx.moveTo(x + hole, y);
        ctx.arc(x, y, hole, 0, TAU, true);
      }
    },
    /** A lumpy round shape: a splat, a bush, a stain. o: { points: 9, wobble: 0.25, seed } */
    blob(ctx, x, y, r, o = {}) {
      const rnd = L.rng(o.seed === undefined ? 1 : o.seed);
      const n = o.points || 9;
      const wob = o.wobble === undefined ? 0.25 : o.wobble;
      const pts = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        const rr = r * (1 - wob / 2 + rnd() * wob);
        pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]);
      }
      begin(ctx);
      for (let i = 0; i <= n; i++) {
        const p = pts[i % n];
        const q = pts[(i + 1) % n];
        const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        if (i === 0) ctx.moveTo(m[0], m[1]);
        else ctx.quadraticCurveTo(p[0], p[1], m[0], m[1]);
      }
      ctx.closePath();
    },
    /** A heart, w wide, its middle at x, y. */
    heart(ctx, x, y, w) {
      const s = w / 2;
      begin(ctx);
      ctx.moveTo(x, y + s * 0.95);
      ctx.bezierCurveTo(x - s * 1.4, y + s * 0.05, x - s * 0.9, y - s * 1.1, x, y - s * 0.45);
      ctx.bezierCurveTo(x + s * 0.9, y - s * 1.1, x + s * 1.4, y + s * 0.05, x, y + s * 0.95);
      ctx.closePath();
    },
    /** An arrow from x1, y1 to x2, y2 as one shape: shaft `width` wide, head `head` long. */
    arrow(ctx, x1, y1, x2, y2, width = 8, head = width * 2.5) {
      const a = Math.atan2(y2 - y1, x2 - x1);
      const len = Math.hypot(x2 - x1, y2 - y1);
      const p = (along, side) => [x1 + Math.cos(a) * along - Math.sin(a) * side, y1 + Math.sin(a) * along + Math.cos(a) * side];
      const h = Math.min(head, len);
      const pts = [p(0, -width / 2), p(len - h, -width / 2), p(len - h, -h * 0.6), p(len, 0), p(len - h, h * 0.6), p(len - h, width / 2), p(0, width / 2)];
      begin(ctx);
      pts.forEach(([px, py], i) => ctx[i ? 'lineTo' : 'moveTo'](px, py));
      ctx.closePath();
    },
    /** A cartoon cloud, w wide, sitting on y. o: { seed, puffs: 5 } */
    cloud(ctx, x, y, w, o = {}) {
      const rnd = L.rng(o.seed === undefined ? 1 : o.seed);
      const n = o.puffs || 5;
      begin(ctx);
      for (let i = 0; i < n; i++) {
        const t = n > 1 ? i / (n - 1) : 0.5;
        const r = w * (0.16 + 0.1 * Math.sin(Math.PI * t)) * (0.85 + rnd() * 0.3);
        const cx = x - w / 2 + w * 0.15 + t * w * 0.7;
        const cy = y - r * 0.8 - Math.sin(Math.PI * t) * w * 0.06;
        ctx.moveTo(cx + r, cy);
        ctx.arc(cx, cy, r, 0, TAU);
      }
      ctx.rect(x - w * 0.36, y - w * 0.14, w * 0.72, w * 0.14);
    },
    /** Rays out from the middle: a burst behind a title, a sun. */
    burst(ctx, x, y, rays, inner, outer, turn = 0) {
      begin(ctx);
      for (let i = 0; i < rays; i++) {
        const a = turn + (i / rays) * TAU;
        const b = a + TAU / rays / 2;
        ctx.moveTo(x + Math.cos(a) * inner, y + Math.sin(a) * inner);
        ctx.lineTo(x + Math.cos((a + b) / 2) * outer, y + Math.sin((a + b) / 2) * outer);
        ctx.lineTo(x + Math.cos(b) * inner, y + Math.sin(b) * inner);
        ctx.closePath();
      }
    },
    /** A ring between two radii (fill it; the hole stays empty). */
    ring(ctx, x, y, outer, inner) {
      begin(ctx);
      ctx.arc(x, y, outer, 0, TAU);
      ctx.moveTo(x + inner, y);
      ctx.arc(x, y, inner, 0, TAU, true);
    },
    /** A wavy line across, from x to x + w: water, a scarf, a flag's edge. Stroke it. */
    wave(ctx, x, y, w, amp, waves = 3, phase = 0) {
      begin(ctx);
      const steps = Math.max(8, Math.round(waves * 16));
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        ctx[i ? 'lineTo' : 'moveTo'](x + t * w, y + Math.sin(phase + t * waves * TAU) * amp);
      }
    },
  };

  // ---------------------------------------------------------------- fills and text
  const stops = (g, colours) => {
    colours.forEach((c, i) => {
      if (Array.isArray(c)) g.addColorStop(c[0], c[1]);
      else g.addColorStop(colours.length > 1 ? i / (colours.length - 1) : 0, c);
    });
    return g;
  };

  const draw = {
    /** A straight gradient through a list of colours (or [t, colour] pairs). */
    gradient: (ctx, x0, y0, x1, y1, colours) => stops(ctx.createLinearGradient(x0, y0, x1, y1), colours),
    /** A round gradient from the middle out. */
    radial: (ctx, x, y, r, colours, r0 = 0) => stops(ctx.createRadialGradient(x, y, r0, x, y, r), colours),
    /** Run fn with a soft glow (a shadow without an offset) round everything it draws. */
    glow(ctx, colour, blur, fn) {
      ctx.save();
      ctx.shadowColor = colour;
      ctx.shadowBlur = blur;
      fn(ctx);
      ctx.restore();
    },
    /**
     * Fill a shape (a Path2D) as if lit from the top left: the colour, a lighter top-left edge and a darker bottom-right
     * one. A quick way to make a tile, a button or a gem look raised. o: { depth: 4, light: 0.35, dark: 0.35 }
     *   const p = new Path2D(); L.path.roundRect(p, 10, 10, 60, 60, 10); L.draw.raised(ctx, p, '#3c7fe0');
     */
    raised(ctx, shape, colour, o = {}) {
      const d = o.depth === undefined ? 4 : o.depth;
      ctx.save();
      ctx.fillStyle = colour;
      ctx.fill(shape);
      ctx.clip(shape);
      ctx.lineWidth = d * 2;
      ctx.lineJoin = 'round';
      ctx.save();
      ctx.translate(d * 0.6, d * 0.6);
      ctx.strokeStyle = L.colour.alpha(L.colour.shade(colour, o.light === undefined ? 0.35 : o.light), 0.9);
      ctx.stroke(shape);
      ctx.restore();
      ctx.translate(-d * 0.6, -d * 0.6);
      ctx.strokeStyle = L.colour.alpha(L.colour.shade(colour, -(o.dark === undefined ? 0.35 : o.dark)), 0.9);
      ctx.stroke(shape);
      ctx.restore();
    },
    /**
     * Text. o: { font: 'Inter, sans-serif', size: 32, weight: 700, fill: '#fff', stroke, line: size / 8 (stroke width),
     * max: shrink to fit this width, align: 'center', baseline: 'middle', shadow: colour }. Returns the size used.
     */
    text(ctx, text, x, y, o = {}) {
      const font = o.font || 'Inter, system-ui, sans-serif';
      let size = o.size || 32;
      const set = () => (ctx.font = `${o.weight || 700} ${size}px ${font}`);
      ctx.save();
      set();
      if (o.max) {
        const w = ctx.measureText(text).width;
        if (w > o.max) {
          size = Math.max(6, Math.floor((size * o.max) / w));
          set();
        }
      }
      ctx.textAlign = o.align || 'center';
      ctx.textBaseline = o.baseline || 'middle';
      if (o.shadow) {
        ctx.shadowColor = o.shadow;
        ctx.shadowBlur = size / 6;
        ctx.shadowOffsetY = size / 14;
      }
      if (o.stroke) {
        ctx.lineJoin = 'round';
        ctx.lineWidth = o.line || size / 8;
        ctx.strokeStyle = o.stroke;
        ctx.strokeText(text, x, y);
        ctx.shadowColor = 'transparent';
      }
      ctx.fillStyle = o.fill || '#ffffff';
      ctx.fillText(text, x, y);
      ctx.restore();
      return size;
    },
  };

  // ---------------------------------------------------------------- sprite sheets
  /**
   * Pack named canvases into one sheet: { canvas, frames: { name: { x, y, w, h } }, draw(ctx, name, x, y, o) }.
   * draw puts the sprite's middle at x, y. o: { scale: 1, turn: 0, alpha: 1, flip: false }. Options: { padding: 2, width: 1024 }
   */
  function sheet(sprites, o = {}) {
    const pad = o.padding === undefined ? 2 : o.padding;
    const width = o.width || 1024;
    const list = Object.entries(sprites).map(([name, c]) => ({ name, c, w: c.width, h: c.height })).sort((a, b) => b.h - a.h || b.w - a.w);
    let x = pad;
    let y = pad;
    let rowH = 0;
    let widest = 0;
    for (const s of list) {
      if (x + s.w + pad > width && x > pad) {
        x = pad;
        y += rowH + pad;
        rowH = 0;
      }
      s.x = x;
      s.y = y;
      x += s.w + pad;
      rowH = Math.max(rowH, s.h);
      widest = Math.max(widest, x);
    }
    const { canvas: c, ctx } = canvas(Math.max(1, widest), y + rowH + pad);
    const frames = {};
    for (const s of list) {
      ctx.drawImage(s.c, s.x, s.y);
      frames[s.name] = { x: s.x, y: s.y, w: s.w, h: s.h };
    }
    return {
      canvas: c,
      frames,
      draw(target, name, px, py, d = {}) {
        const f = frames[name];
        if (!f) throw new Error(`No sprite called ${name} on this sheet`);
        const scale = d.scale === undefined ? 1 : d.scale;
        target.save();
        target.translate(px, py);
        if (d.turn) target.rotate(d.turn);
        target.scale(d.flip ? -scale : scale, scale);
        if (d.alpha !== undefined) target.globalAlpha *= d.alpha;
        target.drawImage(c, f.x, f.y, f.w, f.h, -f.w / 2, -f.h / 2, f.w, f.h);
        target.restore();
      },
    };
  }

  Object.assign(L, { canvas, sprite, toCanvas, pattern, path, draw, sheet });
})();
