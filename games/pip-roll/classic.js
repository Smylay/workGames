// Pip Roll, Classic look: flat colours, a brown cartoon hillside and a blue sky, the way the game looked
// before Pop-Up Book. It reads the game through G and changes nothing in it.
WorkGames.pipRoll = WorkGames.pipRoll || {};
WorkGames.pipRoll.classic = function classic(G) {
  'use strict';
  const { view, H, R, clamp } = G;
  const g = view.ctx;
  let dice = 5; // its own, so the game's stay the same in both looks
  const random = () => (dice = (dice * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 20; i++) random();
  let blink = 0;
  const clouds = Array.from({ length: 10 }, (_, i) => ({ x: i * 420 + random() * 200, y: 40 + random() * 140, s: 0.6 + random() * 0.8 }));

  function drawBackground() {
    const vw = view.width;
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#5bb6ff');
    sky.addColorStop(1, '#d7f0ff');
    g.fillStyle = sky;
    g.fillRect(0, 0, vw, H);
    g.fillStyle = 'rgba(255, 240, 180, 0.9)';
    g.beginPath();
    g.arc(vw - 140, 90, 46, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.9)';
    for (const c of clouds) {
      const x = ((((c.x - G.cam.x * 0.2) % 4200) + 4200) % 4200) - 200;
      if (x > vw + 200) continue;
      const y = c.y - G.cam.y * 0.1;
      for (const [dx, dy, rx, ry] of [[0, 0, 60, 22], [40, -14, 42, 22], [-36, -6, 34, 18]]) {
        g.beginPath();
        g.ellipse(x + dx * c.s, y + dy * c.s, rx * c.s, ry * c.s, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
    for (const [factor, color, amp, base] of [[0.25, '#9fd4a8', 60, 330], [0.5, '#7cc48b', 45, 380]]) {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(0, H);
      for (let x = 0; x <= vw + 20; x += 20) {
        const wx = x + G.cam.x * factor;
        g.lineTo(x, base - G.cam.y * factor * 0.5 - Math.sin(wx / 180) * amp - Math.sin(wx / 71) * amp * 0.3);
      }
      g.lineTo(vw, H);
      g.closePath();
      g.fill();
    }
  }

  function drawIslands() {
    for (const isl of G.level.islands) {
      g.beginPath();
      g.moveTo(isl[0][0], G.world.height + 400);
      for (const [x, y] of isl) g.lineTo(x, y);
      g.lineTo(isl[isl.length - 1][0], G.world.height + 400);
      g.closePath();
      g.fillStyle = '#8b5a33';
      g.fill();
      // Dirt speckles via a clipped pattern of dots.
      g.save();
      g.clip();
      g.fillStyle = 'rgba(0,0,0,0.12)';
      const x0 = Math.max(isl[0][0], G.cam.x - 20);
      const x1 = Math.min(isl[isl.length - 1][0], G.cam.x + view.width + 20);
      for (let x = Math.floor(x0 / 40) * 40; x < x1; x += 40) {
        for (let y = 220; y < G.world.height + 40; y += 36) {
          g.beginPath();
          g.arc(x + ((y * 7) % 30), y + ((x * 3) % 17), 4, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.restore();
      // Grass on top (not on vertical walls).
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.strokeStyle = '#3fae49';
      g.lineWidth = 14;
      g.beginPath();
      for (let k = 0; k < isl.length - 1; k++) {
        const [ax, ay] = isl[k];
        const [bx, by] = isl[k + 1];
        if (Math.abs(bx - ax) < 1) continue;
        g.moveTo(ax, ay + 4);
        g.lineTo(bx, by + 4);
      }
      g.stroke();
      g.strokeStyle = '#6fd46f';
      g.lineWidth = 5;
      g.stroke();
    }
  }

  function drawRectStone(x, y, w, hh) {
    g.fillStyle = '#9aa1ab';
    g.fillRect(x, y, w, hh);
    g.strokeStyle = 'rgba(0,0,0,0.18)';
    g.lineWidth = 2;
    for (let yy = y + 24; yy < y + hh; yy += 24) {
      g.beginPath();
      g.moveTo(x, yy);
      g.lineTo(x + w, yy);
      g.stroke();
    }
    for (let yy = y, row = 0; yy < y + hh; yy += 24, row++) {
      for (let xx = x + (row % 2 ? 20 : 40); xx < x + w; xx += 40) {
        g.beginPath();
        g.moveTo(xx, yy);
        g.lineTo(xx, Math.min(y + hh, yy + 24));
        g.stroke();
      }
    }
    g.fillStyle = '#c3c9d1';
    g.fillRect(x, y, w, 5);
    g.strokeStyle = '#5c636d';
    g.lineWidth = 2;
    g.strokeRect(x + 1, y + 1, w - 2, hh - 2);
  }

  function drawThings() {
    for (const b of G.level.blocks || []) drawRectStone(b[0], b[1], b[2], b[3]);
    for (const w2 of G.world.water) {
      g.fillStyle = 'rgba(40, 140, 230, 0.75)';
      g.beginPath();
      g.moveTo(w2.x, w2.y + w2.h + 200);
      for (let x = w2.x; x <= w2.x + w2.w; x += 16) g.lineTo(x, w2.y + Math.sin(x / 30 + G.world.t * 3) * 4);
      g.lineTo(w2.x + w2.w, w2.y + w2.h + 200);
      g.closePath();
      g.fill();
    }
    for (const sp of G.world.spikes) {
      g.fillStyle = '#cfd4da';
      g.strokeStyle = '#6c757d';
      g.lineWidth = 2;
      for (let k = 0; k < sp.n; k++) {
        const x = sp.x + k * 28;
        g.beginPath();
        g.moveTo(x, sp.y);
        g.lineTo(x + 14, sp.y - 26);
        g.lineTo(x + 28, sp.y);
        g.closePath();
        g.fill();
        g.stroke();
      }
    }
    for (const s of G.world.springs) {
      const squash = s.anim > 0 ? 6 : 0;
      g.fillStyle = '#495057';
      g.fillRect(s.x, s.y - 6, s.w, 6);
      g.strokeStyle = '#adb5bd';
      g.lineWidth = 3;
      g.beginPath();
      for (let k = 0; k <= 4; k++) g.lineTo(s.x + 10 + (k % 2) * 36, s.y - 6 - k * (2.5 - squash / 10));
      g.stroke();
      g.fillStyle = '#e03131';
      g.fillRect(s.x - 2, s.y - s.h - 2 + squash, s.w + 4, 8);
    }
    for (const m of G.world.movers) {
      g.fillStyle = '#6c757d';
      g.fillRect(m.x, m.y, m.w, m.h);
      g.fillStyle = '#ced4da';
      g.fillRect(m.x, m.y, m.w, 5);
      g.fillStyle = '#343a40';
      for (let x = m.x + 12; x < m.x + m.w; x += 30) {
        g.beginPath();
        g.arc(x, m.y + m.h / 2 + 2, 3, 0, Math.PI * 2);
        g.fill();
      }
    }
    for (const b of G.world.boxes) {
      g.fillStyle = '#c7873f';
      g.fillRect(b.x, b.y, b.w, b.h);
      g.strokeStyle = '#7a4b1c';
      g.lineWidth = 4;
      g.strokeRect(b.x + 2, b.y + 2, b.w - 4, b.h - 4);
      g.beginPath();
      g.moveTo(b.x + 6, b.y + 6);
      g.lineTo(b.x + b.w - 6, b.y + b.h - 6);
      g.moveTo(b.x + b.w - 6, b.y + 6);
      g.lineTo(b.x + 6, b.y + b.h - 6);
      g.stroke();
    }
    for (const e of G.world.enemies) {
      if (e.dead && e.squash > 0.6) continue;
      const sq = e.dead ? Math.min(1, e.squash * 5) : 0;
      const hh = e.h * (1 - sq * 0.75);
      const y = e.y + e.h - hh;
      g.fillStyle = '#7048e8';
      g.fillRect(e.x, y, e.w, hh);
      g.fillStyle = '#5f3dc4';
      g.fillRect(e.x, y + hh - 6, e.w, 6);
      if (!e.dead) {
        const look = clamp((G.ball.x - (e.x + e.w / 2)) / 200, -1, 1) * 3;
        for (const ex of [e.x + 13, e.x + 31]) {
          g.fillStyle = '#fff';
          g.beginPath();
          g.arc(ex, y + 15, 6, 0, Math.PI * 2);
          g.fill();
          g.fillStyle = '#000';
          g.beginPath();
          g.arc(ex + look, y + 16, 3, 0, Math.PI * 2);
          g.fill();
        }
        g.strokeStyle = '#000';
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(e.x + 6, y + 6);
        g.lineTo(e.x + 19, y + 10);
        g.moveTo(e.x + e.w - 6, y + 6);
        g.lineTo(e.x + e.w - 19, y + 10);
        g.stroke();
      }
    }
    for (const s of G.world.stars) {
      if (s.got) continue;
      drawStar(s.x, s.y + Math.sin(G.world.t * 3 + s.x) * 4, 16, G.world.t * 1.5);
    }
    for (const c of G.world.checkpoints) {
      g.fillStyle = '#495057';
      g.fillRect(c.x - 2, c.y - 90, 4, 90);
      g.fillStyle = c.on ? '#40c057' : '#adb5bd';
      g.beginPath();
      g.moveTo(c.x + 2, c.y - 90);
      g.lineTo(c.x + 40, c.y - 78);
      g.lineTo(c.x + 2, c.y - 66);
      g.closePath();
      g.fill();
    }
    const gl = G.world.goal;
    g.fillStyle = '#343a40';
    g.fillRect(gl.x - 3, gl.y - 150, 6, 150);
    g.fillStyle = '#ffd43b';
    g.beginPath();
    g.arc(gl.x, gl.y - 152, 7, 0, Math.PI * 2);
    g.fill();
    const wave = Math.sin(G.world.t * 5) * 5;
    g.fillStyle = '#e03131';
    g.beginPath();
    g.moveTo(gl.x + 3, gl.y - 145);
    g.quadraticCurveTo(gl.x + 40, gl.y - 140 + wave, gl.x + 75, gl.y - 128);
    g.quadraticCurveTo(gl.x + 40, gl.y - 116 - wave, gl.x + 3, gl.y - 105);
    g.closePath();
    g.fill();
  }

  function drawStar(x, y, r, rot) {
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.fillStyle = '#ffd43b';
    g.strokeStyle = '#f08c00';
    g.lineWidth = 2;
    g.beginPath();
    for (let k = 0; k < 10; k++) {
      const rr = k % 2 ? r * 0.45 : r;
      const a = (k * Math.PI) / 5 - Math.PI / 2;
      g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
  }

  function drawBall() {
    const b = G.ball;
    if (G.state === 'dead' && b.popped) {
      // A little burst of bits.
      const t = 0.9 - G.deadTimer;
      g.fillStyle = '#20c997';
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        g.beginPath();
        g.arc(b.x + Math.cos(a) * t * 160, b.y + Math.sin(a) * t * 160 + t * t * 300, 5 * (1 - t), 0, Math.PI * 2);
        g.fill();
      }
      return;
    }
    g.save();
    g.translate(b.x, b.y);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.beginPath();
    g.ellipse(0, R - 2, R * 0.9, 5, 0, 0, Math.PI * 2);
    g.fill();
    const grad = g.createRadialGradient(-7, -9, 3, 0, 0, R);
    grad.addColorStop(0, '#9ff5d8');
    grad.addColorStop(0.5, '#20c997');
    grad.addColorStop(1, '#0c8a68');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(0, 0, R, 0, Math.PI * 2);
    g.fill();
    // Rolling stripe.
    g.save();
    g.rotate(b.angle);
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 4;
    g.beginPath();
    g.arc(0, 0, R * 0.68, -0.5, 0.5);
    g.stroke();
    g.restore();
    // Eyes look where Pip is going.
    blink = (blink + 1 / 60) % 4;
    const open = blink < 3.85 ? 1 : 0.15;
    const ex = b.look * 5;
    for (const dx of [-6, 6]) {
      g.fillStyle = '#fff';
      g.beginPath();
      g.ellipse(dx + ex, -5, 5, 6 * open, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#212529';
      g.beginPath();
      g.ellipse(dx + ex + b.look * 1.5, -4, 2.6, 3.2 * open, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  function draw() {
    view.begin();
    g.save();
    g.beginPath();
    g.rect(0, 0, view.width, H);
    g.clip();
    drawBackground();
    if (G.level) {
      g.save();
      g.translate(-Math.round(G.cam.x), -Math.round(G.cam.y));
      drawIslands();
      drawThings();
      drawBall();
      g.restore();
      if (G.toast) {
        g.globalAlpha = Math.min(1, G.toast.left * 3);
        g.fillStyle = 'rgba(0,0,0,0.45)';
        g.font = '900 26px Arial, sans-serif';
        const tw = g.measureText(G.toast.text).width;
        g.fillRect(view.width / 2 - tw / 2 - 16, 70, tw + 32, 44);
        g.fillStyle = '#fff';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(G.toast.text, view.width / 2, 93);
        g.globalAlpha = 1;
      }
      if (G.tip) {
        g.globalAlpha = Math.min(1, G.tip.left);
        g.font = '700 17px Arial, sans-serif';
        const tw = g.measureText(G.tip.text).width;
        g.fillStyle = 'rgba(0,0,0,0.5)';
        g.fillRect(view.width / 2 - tw / 2 - 14, H - 54, tw + 28, 36);
        g.fillStyle = '#fff';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(G.tip.text, view.width / 2, H - 36);
        g.globalAlpha = 1;
      }
    }
    g.restore();
  }

  return { draw };
};
