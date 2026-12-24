// Space Rocks, Classic look: thin glowing lines on black, the way the game looked before Tin Toys.
// It reads the game through G and changes nothing in it.
WorkGames.spaceRocks = WorkGames.spaceRocks || {};
WorkGames.spaceRocks.classic = function classic(G) {
  'use strict';
  const { view, W, H, SHIP_R } = G;
  const g = view.ctx;
  const COLOURS = { ship: '#ffffff', fire: '#ff9f1c', jump: '#7cf6ff', rock: '#d7dcff', saucer: '#ff4d6d' };
  let dice = 5; // its own, so the game's stay the same in both looks
  const random = () => (dice = (dice * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 20; i++) random();
  const stars = Array.from({ length: 140 }, () => ({ x: random() * W, y: random() * H, r: 0.4 + random() * 1.3, a: 0.3 + random() * 0.7, tw: random() * 6 }));

  function drawShip(x, y, angle, flame) {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    if (flame) {
      g.strokeStyle = '#ff9f1c';
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(-8, -5);
      g.lineTo(-16 - random() * 8, 0);
      g.lineTo(-8, 5);
      g.stroke();
    }
    g.strokeStyle = '#ffffff';
    g.fillStyle = '#0b0620';
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(16, 0);
    g.lineTo(-11, -10);
    g.lineTo(-6, 0);
    g.lineTo(-11, 10);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();
  }

  function draw() {
    view.begin();
    g.save();
    if (G.shake > 0) g.translate((random() - 0.5) * 14 * G.shake, (random() - 0.5) * 14 * G.shake);
    const bg = g.createRadialGradient(W * 0.6, H * 0.4, 20, W * 0.6, H * 0.4, W * 0.8);
    bg.addColorStop(0, '#1c0f45');
    bg.addColorStop(0.6, '#0b061f');
    bg.addColorStop(1, '#030109');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    for (const s of stars) {
      g.globalAlpha = s.a * (0.7 + 0.3 * Math.sin(G.time * 2 + s.tw));
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
    g.beginPath();
    g.rect(0, 0, W, H);
    g.clip();

    g.save();
    g.shadowColor = '#b8c0ff';
    g.shadowBlur = 10;
    g.strokeStyle = '#d7dcff';
    g.lineWidth = 2.4;
    g.lineJoin = 'round';
    for (const r of G.rocks) {
      G.wrapped(r.x, r.y, r.r, (x, y) => {
        g.save();
        g.translate(x, y);
        g.rotate(r.rot);
        g.beginPath();
        r.shape.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
        g.closePath();
        g.fillStyle = 'rgba(255,255,255,0.04)';
        g.fill();
        g.stroke();
        g.restore();
      });
    }
    g.restore();

    if (G.saucer) {
      g.save();
      g.translate(G.saucer.x, G.saucer.y);
      const s = G.saucer.r / 18;
      g.scale(s, s);
      g.shadowColor = '#ff4d6d';
      g.shadowBlur = 14;
      g.strokeStyle = '#ff8fa3';
      g.lineWidth = 2.2 / s;
      g.beginPath();
      g.ellipse(0, 2, 20, 7, 0, 0, Math.PI * 2);
      g.moveTo(-9, -3);
      g.quadraticCurveTo(0, -16, 9, -3);
      g.stroke();
      g.restore();
    }

    g.save();
    g.shadowColor = '#7cf6ff';
    g.shadowBlur = 10;
    g.fillStyle = '#7cf6ff';
    for (const b of G.bullets) {
      g.beginPath();
      g.arc(b.x, b.y, 2.4, 0, Math.PI * 2);
      g.fill();
    }
    g.shadowColor = '#ff4d6d';
    g.fillStyle = '#ff8fa3';
    for (const b of G.enemyBullets) {
      g.beginPath();
      g.arc(b.x, b.y, 2.6, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();

    if (G.ship && (G.ship.invulnerable <= 0 || Math.floor(G.ship.invulnerable * 8) % 2 === 0)) {
      g.save();
      g.shadowColor = '#ffffff';
      g.shadowBlur = 10;
      G.wrapped(G.ship.x, G.ship.y, SHIP_R + 4, (x, y) => drawShip(x, y, G.ship.angle, G.ship.thrusting));
      g.restore();
    }

    for (const p of G.particles) {
      g.globalAlpha = Math.min(1, p.life * 1.8);
      g.fillStyle = COLOURS[p.kind];
      g.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
    }
    g.globalAlpha = 1;

    if (G.banner) {
      g.globalAlpha = Math.min(1, G.banner.left * 2);
      g.fillStyle = '#fff';
      g.font = '900 36px Arial, sans-serif';
      g.textAlign = 'center';
      g.fillText(G.banner.text, W / 2, H * 0.3);
      g.globalAlpha = 1;
    }
    g.restore();
  }

  return { margin: 0, draw };
};
