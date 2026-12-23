/* Painted smoke, blasts and flames for both games. Dev only (see sprites.js). */
(() => {
  const A = window.PAINT, SP = window.SPRITES; const { fbm, smooth, clamp, lerp } = A;
  const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
  const ramp = (stops) => { const s = stops.map(([t, c]) => [t, hex(c)]); return (v) => { if (v <= s[0][0]) return s[0][1]; for (let i = 1; i < s.length; i++) if (v < s[i][0]) { const t = (v - s[i - 1][0]) / (s[i][0] - s[i - 1][0]); return [0, 1, 2].map((k) => lerp(s[i - 1][1][k], s[i][1][k], t)); } return s[s.length - 1][1]; }; };
  /** shape(x, y) -> how thick the cloud is there (0 is its edge); colour(lit, thick, x, y) -> rgb; alpha(thick, x, y) -> 0..1. */
  function cloud(id, n, shape, colour, alpha, dab = 2, hard = 1) {
    const px = new Float32Array(n * n * 3), a = new Float32Array(n * n), H = new Float32Array(n * n);
    for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) H[i] = shape((x / n) * 2 - 1, (y / n) * 2 - 1);
    for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) { const u = (x / n) * 2 - 1, v = (y / n) * 2 - 1; const l = H[y * n + Math.max(0, x - 2)], r = H[y * n + Math.min(n - 1, x + 2)], t = H[Math.max(0, y - 2) * n + x], b = H[Math.min(n - 1, y + 2) * n + x]; const k = (n / 9) * hard; const nx = (l - r) * k, ny = (t - b) * k, L = 1 / Math.hypot(nx, ny, 1); const lit = clamp(0.42 + (nx * 0.55 - ny * 0.75) * L * 0.62); const c = colour(lit, H[i], u, v); px[i * 3] = c[0]; px[i * 3 + 1] = c[1]; px[i * 3 + 2] = c[2]; a[i] = alpha(H[i], u, v) * smooth(1, 0.86, Math.hypot(u, v)); }
    const p = A.paint(px, n, n, dab, 0.3); const cv = document.createElement('canvas'); cv.width = cv.height = n; const g = cv.getContext('2d'), I = g.createImageData(n, n); for (let i = 0; i < n * n; i++) { for (let q = 0; q < 3; q++) I.data[i * 4 + q] = p[i * 3 + q] * 255; I.data[i * 4 + 3] = a[i] * 255; } g.putImageData(I, 0, 0); SP.out.push({ id, cv, ax: n / 2, ay: n / 2, s: n / 2 });
  }
  // Every cloud is two units across, so a game draws it at its radius.
  const lump = (s, k = 1.7, amp = 1.0) => (x, y) => 0.78 - Math.hypot(x, y) * 1.12 + (fbm(x * k + s * 7.3 + 20, y * k + s * 3.1 + 20, 3) - 0.5) * amp + (0.5 - Math.abs(fbm(x * 4 + s + 40, y * 4 + 9, 2) - 0.5) * 2) * 0.16;
  SP.sets.smoke = () => {
    const TONE = { soot: [['#14100f', '#2c2623'], ['#473d37', '#6d5d51']], dust: [['#4b3b31', '#6d594a'], ['#947c68', '#bba48b']], steam: [['#6b6d69', '#8d8d86'], ['#adaaa0', '#d3cdbf']] };
    for (const [t, [a, b]] of Object.entries(TONE)) { const R = ramp([[0.1, a[0]], [0.4, a[1]], [0.62, b[0]], [0.9, b[1]]]); for (let n = 0; n < 5; n++) cloud(`puff.${t}.${n}`, 112, lump(n + t.length * 5), (l) => R(l), (d) => smooth(0.02, 0.46, d) * 0.92, 3, 0.55); }
    // a blast, start to end: white heart, orange lumps, then soot that tears apart
    const FIRE = ramp([[0, '#1c1614'], [0.2, '#3a2a24'], [0.36, '#7c3a22'], [0.54, '#c9682f'], [0.74, '#f0a650'], [0.92, '#ffe3a4'], [1.1, '#fff6dc']]);
    for (let q = 0; q < 2; q++) for (let f = 0; f < 10; f++) { const t = f / 9, R = 0.34 + 0.62 * (1 - Math.pow(1 - t, 2.4)), heat = Math.pow(1 - t, 1.25); const sh = (x, y) => { const X = x / R, Y = y / R + t * 0.06; return 0.86 - Math.hypot(X, Y) * 0.98 + (fbm(X * 2.3 + q * 31 + 50, Y * 2.3 + t * 0.7 + 50, 4) - 0.5) * (0.9 + t * 0.7) - t * t * 0.34; }; cloud(`blast.${q}.${f}`, 168, sh, (l, d) => FIRE(clamp(heat * 0.95 + d * (0.7 * heat + 0.05) + (l - 0.42) * (0.4 + 0.2 * (1 - heat)) + 0.02, 0, 1.1)), (d) => smooth(0, 0.16 + t * 0.3, d) * (1 - smooth(0.72, 1.06, t) * 0.85), 3); }
    // tongues of fire along a floor, foot at the bottom middle
    const FLAME = ramp([[0, '#6e2a18'], [0.25, '#b8502a'], [0.5, '#e8903c'], [0.8, '#ffd688'], [1, '#fff0c4']]);
    for (let f = 0; f < 6; f++) { const n = 120, cv = document.createElement('canvas'); cv.width = n; cv.height = n; const px = new Float32Array(n * n * 3), a = new Float32Array(n * n); for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) { const u = (x / n) * 2 - 1, v = 1 - y / n; const b = fbm(u * 2.6 + f * 1.7 + 30, v * 2.4 - f * 0.9 + 30, 3), top = 0.24 + 0.72 * Math.pow(b, 1.1) * (1 - u * u * 0.8); const d = (top - v) / top; const c = FLAME(clamp(d * 1.15 + (b - 0.5) * 0.5)); px[i * 3] = c[0]; px[i * 3 + 1] = c[1]; px[i * 3 + 2] = c[2]; a[i] = smooth(0, 0.3, d) * smooth(1, 0.8, Math.abs(u)); } const p = A.paint(px, n, n, 2, 0.3); const g = cv.getContext('2d'), I = g.createImageData(n, n); for (let i = 0; i < n * n; i++) { for (let q = 0; q < 3; q++) I.data[i * 4 + q] = p[i * 3 + q] * 255; I.data[i * 4 + 3] = a[i] * 240; } g.putImageData(I, 0, 0); SP.out.push({ id: 'flame.' + f, cv, ax: n / 2, ay: n, s: n / 2 }); }
  };
})();
