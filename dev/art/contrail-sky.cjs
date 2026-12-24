// Paints the sky behind Contrail's menu cover: a sea of clouds with the sun low over it, marched through in a shader.
// Development only. contrail.py puts the jets and their trails in front, seen through the same camera (LENS, PITCH, ROLL).
//
//   node dev/art/contrail-sky.cjs /tmp/sky.png [width] [passes]
const fs = require('fs');
const { chromium } = require('playwright');

const [out = 'sky.png', width = '1920', passes = '8'] = process.argv.slice(2);
const W = +width;
const H = Math.round((W * 9) / 16);

const FRAG = `#version 300 es
precision highp float; precision highp int;
uniform vec2 size; uniform float pass; out vec4 col;
const float LENS = 28.0 / 36.0, PITCH = 0.1, ROLL = 0.2;
const vec3 SUN = normalize(vec3(0.33, 0.9, 0.24));
float h31(ivec3 p) { uint h = uint(p.x) * 374761393u + uint(p.y) * 668265263u + uint(p.z) * 1442695041u; h = (h ^ (h >> 13)) * 1274126177u; return float(h ^ (h >> 16)) / 4294967295.0; }
float noise(vec3 p) {
  ivec3 i = ivec3(floor(p)); vec3 f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  ivec2 e = ivec2(0, 1);
  return mix(mix(mix(h31(i), h31(i + e.yxx), f.x), mix(h31(i + e.xyx), h31(i + e.yyx), f.x), f.y), mix(mix(h31(i + e.xxy), h31(i + e.yxy), f.x), mix(h31(i + e.xyy), h31(i + e.yyy), f.x), f.y), f.z);
}
float billow(vec3 p, int n) { float s = 0.0, a = 0.5, t = 0.0; for (int i = 0; i < n; i++) { s += a * (1.0 - abs(noise(p) * 2.0 - 1.0)); t += a; a *= 0.5; p = p * 2.07 + 17.3; } return s / t; }
float hills(vec2 p) {
  float low = noise(vec3(p / 1500.0, 3.7)) * 0.65 + noise(vec3(p / 620.0, 8.2)) * 0.35;
  float h = -330.0 + 210.0 * low;
  // towers, kept off the middle of the picture
  float side = smoothstep(0.1, 0.42, abs(p.x / max(p.y, 200.0) - 0.03));
  h += 760.0 * smoothstep(0.5, 0.86, noise(vec3(p / 1250.0, 21.4))) * side * smoothstep(500.0, 1300.0, p.y);
  return h;
}
float density(vec3 p, int n) {
  float top = hills(p.xy);
  float d = (top - p.z) / 150.0;
  if (d < -1.2) return 0.0;
  d += (billow(p / 330.0, n) - 0.62) * 2.5;
  return clamp(d * 1.5, 0.0, 1.0);
}
vec3 sky(vec3 d, float disc) {
  float up = d.z, s = max(dot(d, SUN), 0.0);
  vec3 c = mix(vec3(0.9, 0.46, 0.2), vec3(0.16, 0.36, 0.46), smoothstep(-0.02, 0.15, up));
  c = mix(c, vec3(0.012, 0.085, 0.2), smoothstep(0.08, 0.5, up));
  c += vec3(1.0, 0.55, 0.22) * (0.28 * pow(s, 8.0) + 0.7 * pow(s, 48.0)) + disc * vec3(1.0, 0.86, 0.6) * 5.0 * smoothstep(0.99955, 0.99985, s);
  // high thin streaks
  if (up > 0.02) { vec2 q = d.xy / up; float z = noise(vec3(q.x * 0.5 + q.y * 0.22, q.y * 1.7 - q.x * 0.5, 1.0)) * 0.6 + noise(vec3(q.x * 1.4 + q.y * 0.6, q.y * 6.0 - q.x * 1.8, 5.0)) * 0.4; c = mix(c, vec3(1.0, 0.8, 0.66), 0.5 * smoothstep(0.52, 0.85, z) * smoothstep(0.03, 0.2, up)); }
  return c;
}
void main() {
  vec2 j = vec2(h31(ivec3(gl_FragCoord.xy, int(pass) * 7 + 1)), h31(ivec3(gl_FragCoord.xy, int(pass) * 7 + 2))) - 0.5;
  vec2 uv = (gl_FragCoord.xy + j - size * 0.5) / size.x;
  float cr = cos(ROLL), sr = sin(ROLL); uv = mat2(cr, sr, -sr, cr) * uv;
  vec3 d = normalize(vec3(uv.x, LENS, uv.y));
  float cp = cos(PITCH), sp = sin(PITCH); d = vec3(d.x, d.y * cp - d.z * sp, d.y * sp + d.z * cp);
  vec3 back = sky(d, 1.0), light = vec3(0.0); float T = 1.0;
  float t = 60.0 + 40.0 * h31(ivec3(gl_FragCoord.xy, int(pass) * 7 + 3)), far = 0.0, mu = dot(d, SUN);
  float phase = 0.55 + 1.9 * pow(max(mu, 0.0), 6.0) + 0.25 * pow(max(-mu, 0.0), 2.0);
  for (int i = 0; i < 260 && t < 16000.0 && T > 0.01; i++) {
    vec3 p = d * t; float dt = 7.0 + t * 0.011;
    if (p.z > 700.0 && d.z > 0.0) break;
    float gap = p.z - hills(p.xy) - 200.0;
    if (gap > 0.0) { t += max(dt, gap * 0.45); continue; }
    float r = density(p, 6);
    if (r > 0.004) {
      float shade = 0.0, l = 14.0; vec3 q = p;
      for (int k = 0; k < 6; k++) { q += SUN * l; shade += density(q, k < 3 ? 4 : 2) * l; l *= 1.75; }
      float sun = exp(-shade * 0.016) * 0.8 + exp(-shade * 0.0035) * 0.2;
      float open = clamp((p.z - hills(p.xy)) / 260.0 + 0.75, 0.12, 1.0);
      vec3 lit = vec3(1.0, 0.66, 0.36) * 1.5 * sun * phase * (1.0 - 0.55 * exp(-r * 6.0)) + mix(vec3(0.11, 0.15, 0.3), vec3(0.2, 0.33, 0.5), open) * open * 0.6;
      lit = mix(lit, sky(normalize(vec3(d.xy, max(d.z, 0.012))), 0.0) * 0.92, 1.0 - exp(-t / 9000.0));
      float a = 1.0 - exp(-r * dt * 0.03);
      light += T * a * lit; T *= 1.0 - a; if (T < 0.02) T = 0.0;
    }
    t += dt * (r > 0.0 ? 1.0 : 1.6);
  }
  if (d.z < 0.0) back = sky(normalize(vec3(d.xy, 0.004)), 0.0);
  col = vec4(light + T * back, 1.0);
}`;

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage();
  page.on('console', (m) => console.log(m.text()));
  const png = await page.evaluate(
    async ({ FRAG, W, H, passes }) => {
      const cv = document.createElement('canvas');
      cv.width = W;
      cv.height = H;
      const gl = cv.getContext('webgl2', { preserveDrawingBuffer: true });
      const sh = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      };
      const pr = gl.createProgram();
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }'));
      gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(pr);
      gl.useProgram(pr);
      gl.getExtension('EXT_color_buffer_float');
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, W, H, 0, gl.RGBA, gl.FLOAT, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.viewport(0, 0, W, H);
      gl.uniform2f(gl.getUniformLocation(pr, 'size'), W, H);
      gl.enable(gl.SCISSOR_TEST);
      const sum = new Float32Array(W * H * 3);
      const part = new Float32Array(W * H * 4);
      const T = 120;
      for (let p = 0; p < passes; p++) {
        gl.uniform1f(gl.getUniformLocation(pr, 'pass'), p);
        for (let y = 0; y < H; y += T) {
          gl.scissor(0, y, W, T);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          gl.finish();
          await new Promise((r) => setTimeout(r));
        }
        gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, part);
        for (let i = 0, n = W * H; i < n; i++) for (let c = 0; c < 3; c++) sum[i * 3 + c] += part[i * 4 + c];
      }
      const o = document.createElement('canvas');
      o.width = W;
      o.height = H;
      const g = o.getContext('2d');
      const im = g.createImageData(W, H);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          for (let c = 0; c < 3; c++) {
            // a soft shoulder, so the bright side of the clouds keeps its shape
            const v = sum[((H - 1 - y) * W + x) * 3 + c] / passes;
            im.data[(y * W + x) * 4 + c] = 255 * Math.min(1, (v * (1 + v / 6)) / (1 + v * 0.62)) ** (1 / 1.9);
          }
          im.data[(y * W + x) * 4 + 3] = 255;
        }
      }
      g.putImageData(im, 0, 0);
      return o.toDataURL('image/png').split(',')[1];
    },
    { FRAG, W, H, passes: +passes },
  );
  fs.writeFileSync(out, Buffer.from(png, 'base64'));
  await browser.close();
})();
