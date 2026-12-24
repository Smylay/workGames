// Prints the menu cover for Paddle Ball: a 1970s tennis poster in the inks of the Centre Court look
// (games/paddle-ball/court.js), without lettering. Development only.
//
//   node dev/covers/paddle-ball.cjs                 writes games/paddle-ball/cover.webp, 1920x1080
//   node dev/covers/paddle-ball.cjs out/cover.webp  writes it somewhere else
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const OUT = process.argv[2] || path.resolve(__dirname, '..', '..', 'games', 'paddle-ball', 'cover.webp');

/** Runs in the page. */
function print() {
  const W = 1920;
  const H = 1080;
  const TAU = Math.PI * 2;
  const INK = {
    paper: '#f4e6c8', brown: '#3b1d17', teal: '#1b6a66', tealDark: '#0f4244', tealLight: '#28837b',
    rust: '#a8321f', orange: '#e2602a', mustard: '#f0ae33', ball: '#e9f23f', skin: '#8a4b2c', hair: '#2a1410',
  };
  const BANDS = [INK.rust, INK.orange, INK.mustard];
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const c = canvas.getContext('2d');
  let seed = 11;
  const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const smooth = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };

  /** Dots that grow with shade(x, y), 0..1. */
  function halftone(cc, colour, gap, shade, box = [0, 0, W, H]) {
    cc.fillStyle = colour;
    for (let y = box[1], row = 0; y <= box[3]; y += gap * 0.866, row++) {
      for (let x = box[0] + (row % 2 ? gap / 2 : 0); x <= box[2]; x += gap) {
        const r = Math.min(1, shade(x, y)) * gap * 0.62;
        if (r < 0.6) continue;
        cc.beginPath();
        cc.arc(x, y, r, 0, TAU);
        cc.fill();
      }
    }
  }

  // ---------------------------------------------------------------- the court and the sun
  c.fillStyle = INK.teal;
  c.fillRect(0, 0, W, H);
  const SUN = { x: 930, y: 470 };
  // Rays, one flat ink on another.
  c.fillStyle = '#1f746e';
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * TAU + 0.06;
    c.beginPath();
    c.moveTo(SUN.x, SUN.y);
    c.arc(SUN.x, SUN.y, 1500, a, a + TAU / 48);
    c.fill();
  }
  for (const [r, colour] of [[436, INK.tealDark], [424, INK.tealLight], [388, INK.rust], [338, INK.orange], [280, INK.mustard], [214, INK.paper]]) {
    c.fillStyle = colour;
    c.beginPath();
    c.arc(SUN.x + 3, SUN.y - 2, r, 0, TAU);
    c.fill();
  }
  halftone(c, INK.orange, 15, (x, y) => {
    const d = Math.hypot(x - SUN.x, y - SUN.y);
    return d < 276 && d > 216 ? smooth(500, 760, y) * 0.8 : 0;
  }, [600, 480, 1260, 800]);
  halftone(c, INK.rust, 15, (x, y) => {
    const d = Math.hypot(x - SUN.x, y - SUN.y);
    return d < 334 && d > 284 ? smooth(520, 820, y) * 0.8 : 0;
  }, [560, 500, 1300, 860]);

  // ---------------------------------------------------------------- the ribbon behind the ball
  // It comes in low from the left, runs under the player, and loops up round the sun to the bat.
  const spine = [];
  const curve = (p0, p1, p2, p3) => {
    for (let i = 0; i <= 90; i++) {
      const t = i / 90;
      const u = 1 - t;
      spine.push([0, 1].map((k) => p0[k] * u ** 3 + p1[k] * 3 * u * u * t + p2[k] * 3 * u * t * t + p3[k] * t ** 3));
    }
  };
  curve([-120, 690], [260, 640], [520, 860], [900, 850]);
  curve([900, 850], [1290, 840], [1560, 660], [1500, 420]);
  curve([1500, 420], [1460, 250], [1330, 190], [1222, 196]);
  const wide = (k) => 40 - 27 * (k / spine.length) ** 1.5;
  const side = (k, o) => {
    const a = spine[Math.max(0, k - 2)];
    const b = spine[Math.min(spine.length - 1, k + 2)];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [spine[k][0] - ((b[1] - a[1]) / len) * o, spine[k][1] + ((b[0] - a[0]) / len) * o];
  };
  const band = (from, to, colour, dx = 0, dy = 0) => {
    c.fillStyle = colour;
    c.beginPath();
    for (let k = 0; k < spine.length; k++) {
      const p = side(k, from * wide(k));
      c.lineTo(p[0] + dx, p[1] + dy);
    }
    for (let k = spine.length - 1; k >= 0; k--) {
      const p = side(k, to * wide(k));
      c.lineTo(p[0] + dx, p[1] + dy);
    }
    c.fill();
  };
  c.globalAlpha = 0.45;
  band(-1.5, 1.5, INK.tealDark, 16, 24);
  c.globalAlpha = 1;
  band(-1.62, 1.62, INK.paper);
  BANDS.forEach((colour, i) => band(i - 1.5, i - 0.49, colour));

  // ---------------------------------------------------------------- the player
  /** A limb with its own width at every joint. */
  const limb = (cc, colour, ...joints) => {
    cc.fillStyle = colour;
    for (let i = 0; i + 1 < joints.length; i++) {
      const [x0, y0, r0] = joints[i];
      const [x1, y1, r1] = joints[i + 1];
      const a = Math.atan2(y1 - y0, x1 - x0);
      const tilt = Math.asin(Math.max(-1, Math.min(1, (r0 - r1) / Math.hypot(x1 - x0, y1 - y0))));
      cc.beginPath();
      cc.arc(x0, y0, r0, a + Math.PI / 2 - tilt, a - Math.PI / 2 + tilt);
      cc.arc(x1, y1, r1, a - Math.PI / 2 + tilt, a + Math.PI / 2 - tilt);
      cc.closePath();
      cc.fill();
    }
  };
  const shape = (cc, colour, draw) => {
    cc.fillStyle = colour;
    cc.beginPath();
    draw(cc);
    cc.fill();
  };
  const mix = ([x0, y0, r0], [x1, y1, r1], t) => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r0 + (r1 - r0) * t];

  function shoe(cc, x, y, angle, flip = 1) {
    cc.save();
    cc.translate(x, y);
    cc.rotate(angle);
    cc.scale(1, flip);
    shape(cc, INK.paper, () => {
      cc.moveTo(-24, -26);
      cc.bezierCurveTo(-34, 0, -34, 14, -26, 26);
      cc.lineTo(74, 26);
      cc.bezierCurveTo(82, 6, 52, -2, 30, -8);
      cc.lineTo(20, -28);
    });
    shape(cc, INK.rust, () => cc.rect(-28, 20, 105, 9));
    for (const [k, colour] of BANDS.entries()) shape(cc, colour, () => {
      cc.moveTo(-6 + k * 12, 20);
      cc.lineTo(3 + k * 12, 20);
      cc.lineTo(15 + k * 12, -12 + k * 2);
      cc.lineTo(6 + k * 12, -14 + k * 2);
    });
    cc.restore();
  }

  const JOINT = {
    hipA: [868, 588, 46], kneeA: [1010, 648, 34], footA: [930, 772, 19],
    hipB: [838, 588, 46], kneeB: [752, 704, 33], footB: [606, 690, 18],
    shoulder: [930, 398, 29], elbow: [1036, 352, 21], hand: [1080, 252, 15],
    shoulder2: [886, 420, 27], elbow2: [988, 494, 20], hand2: [1096, 448, 13],
  };
  const BAT = { x: 1148, y: 144, angle: 0.60 };

  function figure(cc) {
    const J = JOINT;
    // The far arm and leg first.
    limb(cc, '#703a22', J.shoulder2, J.elbow2, J.hand2);
    shape(cc, '#703a22', () => cc.ellipse(1110, 440, 23, 14, -0.45, 0, TAU));
    limb(cc, '#703a22', J.hipB, J.kneeB, J.footB);
    limb(cc, INK.paper, mix(J.kneeB, J.footB, 0.45), J.footB);
    limb(cc, INK.rust, mix(J.kneeB, J.footB, 0.50), mix(J.kneeB, J.footB, 0.55));
    limb(cc, INK.mustard, mix(J.kneeB, J.footB, 0.63), mix(J.kneeB, J.footB, 0.68));
    shoe(cc, 592, 690, 1.86);
    // The near leg, bent under the jump.
    limb(cc, INK.skin, J.hipA, J.kneeA, J.footA);
    limb(cc, INK.paper, mix(J.kneeA, J.footA, 0.42), J.footA);
    limb(cc, INK.rust, mix(J.kneeA, J.footA, 0.48), mix(J.kneeA, J.footA, 0.54));
    limb(cc, INK.mustard, mix(J.kneeA, J.footA, 0.64), mix(J.kneeA, J.footA, 0.70));
    shoe(cc, 926, 786, 0.62);
    // Shorts.
    shape(cc, INK.paper, () => {
      cc.moveTo(812, 540);
      cc.bezierCurveTo(780, 580, 770, 610, 752, 640);
      cc.lineTo(828, 676);
      cc.bezierCurveTo(846, 662, 858, 654, 872, 648);
      cc.lineTo(950, 682);
      cc.bezierCurveTo(972, 650, 978, 620, 972, 594);
      cc.lineTo(918, 540);
    });
    shape(cc, INK.rust, () => {
      cc.moveTo(902, 540);
      cc.lineTo(918, 540);
      cc.bezierCurveTo(944, 584, 960, 620, 966, 656);
      cc.lineTo(950, 682);
      cc.bezierCurveTo(944, 630, 930, 590, 902, 540);
    });
    // Shirt, with the stripes of the poster across the chest.
    const shirt = () => {
      cc.moveTo(884, 372);
      cc.bezierCurveTo(846, 392, 836, 430, 830, 470);
      cc.bezierCurveTo(822, 510, 812, 536, 806, 562);
      cc.bezierCurveTo(846, 584, 894, 582, 928, 562);
      cc.bezierCurveTo(938, 520, 958, 480, 964, 440);
      cc.bezierCurveTo(970, 410, 958, 380, 930, 366);
    };
    shape(cc, INK.orange, shirt);
    cc.save();
    cc.beginPath();
    shirt();
    cc.clip();
    for (const [k, colour] of [INK.paper, INK.rust, INK.mustard].entries()) {
      cc.strokeStyle = colour;
      cc.lineWidth = 17;
      cc.beginPath();
      cc.moveTo(800, 462 + k * 17);
      cc.quadraticCurveTo(890, 500 + k * 17, 990, 452 + k * 17);
      cc.stroke();
    }
    cc.restore();
    // Neck, hair blown back, face looking up at the ball.
        shape(cc, INK.hair, () => {
      cc.moveTo(958, 246);
      cc.bezierCurveTo(900, 214, 838, 240, 826, 292);
      cc.bezierCurveTo(800, 300, 772, 296, 752, 282);
      cc.bezierCurveTo(764, 316, 786, 332, 806, 336);
      cc.bezierCurveTo(792, 350, 774, 356, 758, 354);
      cc.bezierCurveTo(796, 390, 868, 396, 892, 352);
      cc.lineTo(950, 330);
    });
    limb(cc, '#703a22', [916, 382, 25], [938, 330, 22]);
    shape(cc, INK.skin, () => {
      cc.moveTo(906, 262);
      cc.bezierCurveTo(930, 240, 966, 240, 982, 262);
      cc.lineTo(992, 282);
      cc.lineTo(1008, 296);
      cc.lineTo(996, 306);
      cc.bezierCurveTo(998, 320, 996, 330, 984, 340);
      cc.bezierCurveTo(966, 354, 938, 352, 922, 338);
      cc.bezierCurveTo(902, 320, 896, 290, 906, 262);
    });
    shape(cc, INK.hair, () => {
      cc.moveTo(984, 254);
      cc.bezierCurveTo(950, 220, 896, 232, 884, 276);
      cc.bezierCurveTo(882, 300, 890, 322, 906, 334);
      cc.bezierCurveTo(918, 316, 914, 298, 922, 284);
      cc.bezierCurveTo(938, 268, 966, 262, 984, 254);
    });
    shape(cc, INK.paper, () => cc.ellipse(973, 288, 8, 4.5, -0.3, 0, TAU));
    shape(cc, INK.hair, () => cc.arc(976, 286.5, 4, 0, TAU));
    cc.strokeStyle = INK.hair;
    cc.lineWidth = 5;
    cc.lineCap = 'round';
    cc.beginPath();
    cc.moveTo(960, 276);
    cc.quadraticCurveTo(972, 270, 984, 275);
    cc.moveTo(976, 324);
    cc.quadraticCurveTo(984, 325, 990, 321);
    cc.stroke();
    // Sweatband, with its tails in the wind.
    cc.strokeStyle = INK.mustard;
    cc.lineWidth = 17;
    cc.lineCap = 'butt';
    cc.beginPath();
    cc.moveTo(990, 264);
    cc.quadraticCurveTo(930, 250, 880, 288);
    cc.stroke();
    shape(cc, INK.mustard, () => {
      cc.moveTo(884, 280);
      cc.bezierCurveTo(840, 300, 800, 270, 742, 246);
      cc.lineTo(752, 270);
      cc.bezierCurveTo(800, 300, 840, 326, 886, 300);
      cc.moveTo(882, 288);
      cc.bezierCurveTo(850, 330, 806, 318, 768, 322);
      cc.lineTo(764, 342);
      cc.bezierCurveTo(816, 344, 862, 344, 890, 298);
    });
    // The bat: strings, frame, throat, grip.
    cc.save();
    cc.translate(BAT.x, BAT.y);
    cc.rotate(BAT.angle);
    cc.fillStyle = 'rgba(244, 230, 200, 0.30)';
    cc.beginPath();
    cc.ellipse(0, 0, 70, 92, 0, 0, TAU);
    cc.fill();
    cc.save();
    cc.clip();
    cc.strokeStyle = INK.paper;
    cc.lineWidth = 3;
    cc.beginPath();
    for (let k = -84; k <= 84; k += 14) {
      cc.moveTo(k, -100);
      cc.lineTo(k, 100);
      cc.moveTo(-100, k);
      cc.lineTo(100, k);
    }
    cc.stroke();
    cc.restore();
    cc.strokeStyle = INK.brown;
    cc.lineWidth = 19;
    cc.beginPath();
    cc.ellipse(0, 0, 70, 92, 0, 0, TAU);
    cc.moveTo(-34, 82);
    cc.lineTo(-7, 130);
    cc.moveTo(34, 82);
    cc.lineTo(7, 130);
    cc.stroke();
    cc.strokeStyle = INK.orange;
    cc.lineWidth = 8;
    cc.beginPath();
    cc.ellipse(0, 0, 70, 92, 0, 0, TAU);
    cc.stroke();
    shape(cc, INK.brown, () => cc.roundRect(-11, 118, 22, 78, 6));
    cc.restore();
    // The near arm, over all of it, and the hand on the grip.
    limb(cc, INK.orange, [928, 402, 34], mix(J.shoulder, J.elbow, 0.55).map((v, i) => (i === 2 ? 31 : v)));
    limb(cc, INK.paper, mix(J.shoulder, J.elbow, 0.50).map((v, i) => (i === 2 ? 31 : v)), mix(J.shoulder, J.elbow, 0.57).map((v, i) => (i === 2 ? 31 : v)));
    limb(cc, INK.skin, mix(J.shoulder, J.elbow, 0.66), J.elbow, J.hand);
    limb(cc, INK.paper, mix(J.elbow, J.hand, 0.62).map((v, i) => (i === 2 ? 19 : v)), mix(J.elbow, J.hand, 0.80).map((v, i) => (i === 2 ? 18 : v)));
    shape(cc, INK.skin, () => cc.ellipse(1088, 236, 22, 19, -0.9, 0, TAU));
  }

  const layer = () => {
    const cv = Object.assign(document.createElement('canvas'), { width: W, height: H });
    return [cv, cv.getContext('2d')];
  };
  const [man, mc] = layer();
  figure(mc);
  const [tint, tc] = layer(); // the whole figure in one ink
  tc.drawImage(man, 0, 0);
  tc.globalCompositeOperation = 'source-in';
  tc.fillStyle = INK.brown;
  tc.fillRect(0, 0, W, H);
  // Shade on the figure, away from the sun.
  mc.globalCompositeOperation = 'source-atop';
  halftone(mc, 'rgba(59, 29, 23, 0.62)', 10, (x, y) => smooth(0.12, 1.0, (y - 380) / 520 + (900 - x) / 700) * 0.62, [540, 200, 1160, 860]);

  c.drawImage(tint, 11, 13); // the brown plate, out of register
  c.drawImage(man, 0, 0);

  // ---------------------------------------------------------------- the hit
  const BALL = { x: 1226, y: 196, r: 47 };
  for (const [size, colour, turn] of [[172, INK.brown, 0], [154, INK.paper, 0], [104, INK.orange, 0.16]]) {
    c.fillStyle = colour;
    c.beginPath();
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * TAU + turn;
      const r = size * (i % 2 ? 0.60 : i % 4 ? 0.84 : 1);
      c.lineTo(BALL.x + Math.cos(a) * r, BALL.y + Math.sin(a) * r);
    }
    c.fill();
  }
  c.fillStyle = INK.brown;
  c.beginPath();
  c.arc(BALL.x + 4, BALL.y + 5, BALL.r + 5, 0, TAU);
  c.fill();
  c.save();
  c.beginPath();
  c.arc(BALL.x, BALL.y, BALL.r, 0, TAU);
  c.fillStyle = INK.ball;
  c.fill();
  c.clip();
  halftone(c, '#b9bd1f', 8, (x, y) => smooth(-20, 70, x - BALL.x + y - BALL.y) * 0.8, [BALL.x - 50, BALL.y - 50, BALL.x + 50, BALL.y + 50]);
  c.strokeStyle = '#fffdf0';
  c.lineWidth = 6;
  c.beginPath();
  c.arc(BALL.x - 50, BALL.y - 22, 46, 0, TAU);
  c.moveTo(BALL.x + 96, BALL.y + 22);
  c.arc(BALL.x + 50, BALL.y + 22, 46, 0, TAU);
  c.stroke();
  c.restore();

  // ---------------------------------------------------------------- the sheet
  // A quiet, darker foot, where the menu prints the title.
  halftone(c, INK.tealDark, 13, (x, y) => Math.max(smooth(770, 1090, y) * 1.05, smooth(0.80, 1.35, Math.hypot((x - 960) / 960, (y - 480) / 640)) * 0.8));
  const foot = c.createLinearGradient(0, 860, 0, H);
  foot.addColorStop(0, 'rgba(15,66,68,0)');
  foot.addColorStop(1, 'rgba(15,66,68,0.85)');
  c.fillStyle = foot;
  c.fillRect(0, 860, W, H - 860);
  for (let i = 0; i < 2600; i++) {
    c.globalAlpha = 0.10 + rand() * 0.35;
    c.fillStyle = rand() < 0.7 ? INK.paper : INK.brown;
    c.beginPath();
    c.arc(rand() * W, rand() * H, 0.5 + rand() * rand() * 2.6, 0, TAU);
    c.fill();
  }
  c.globalAlpha = 1;
  for (const [x, y, w, h] of [[480, 0, 1, 0], [1440, 0, 1, 0], [0, 540, 0, 1]]) {
    const grad = w ? c.createLinearGradient(x - 16, 0, x + 16, 0) : c.createLinearGradient(0, y - 16, 0, y + 16);
    grad.addColorStop(0, 'rgba(60,30,20,0)');
    grad.addColorStop(0.46, 'rgba(60,30,20,0.17)');
    grad.addColorStop(0.5, 'rgba(255,245,220,0.30)');
    grad.addColorStop(0.56, 'rgba(255,245,220,0.09)');
    grad.addColorStop(1, 'rgba(255,245,220,0)');
    c.fillStyle = grad;
    if (w) c.fillRect(x - 16, 0, 32, H);
    else c.fillRect(0, y - 16, W, 32);
  }
  const px = c.getImageData(0, 0, W, H);
  for (let i = 0; i < px.data.length; i += 4) {
    const n = (rand() - 0.5) * 17;
    for (let k = 0; k < 3; k++) px.data[i + k] += n;
  }
  c.putImageData(px, 0, 0);
  return canvas.toDataURL('image/webp', 0.78);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const url = await page.evaluate(print);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, Buffer.from(url.split(',')[1], 'base64'));
  console.log(`${OUT}: ${Math.round(fs.statSync(OUT).size / 1024)} KB`);
  await browser.close();
})();
