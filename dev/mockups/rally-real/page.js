// The page: buttons for the looks, pause, and the address for pictures (?look=film&at=545&photo&still), or just #film.
// ?w=0.5 starts at half detail; ?bare leaves the car out.
(async () => {
  const q = new URLSearchParams(location.search);
  const canvas = document.getElementById('view'), hud = document.getElementById('hud'), bar = document.getElementById('bar'), wait = document.getElementById('wait');
  const LOOKS = window.LOOKS2, ORDER = ['sun', 'film', 'slate', 'blue', 'mist'];
  await new Promise((r) => setTimeout(r, 30)); // let the page say that it is loading
  await document.fonts.load('700 40px "Archivo Narrow Real"');
  const show = (window.show = window.makeReal(window.THREE, canvas, hud));
  await show.ready;
  const asked = q.get('look') || location.hash.slice(1);
  let look = LOOKS[asked] ? asked : 'film';
  let playing = !q.has('still') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const PHOTO = { along: 4.6, side: 3.1, up: 0.02, lookAlong: -0.1, lookUp: 0.12, fov: 40, focus: 5.4 };
  function wear(id) {
    look = id;
    show.dress(id);
    for (const b of bar.querySelectorAll('[data-look]')) { b.classList.toggle('on', b.dataset.look === id); b.setAttribute('aria-pressed', b.dataset.look === id); }
    show.draw();
  }
  const button = (text, on, attrs = {}) => { const b = document.createElement('button'); b.textContent = text; Object.assign(b.dataset, attrs); b.onclick = on; bar.append(b); return b; };
  for (const id of ORDER) button(LOOKS[id].name, () => wear(id), { look: id });
  const pause = button(playing ? 'Pause' : 'Play', () => { playing = !playing; pause.textContent = playing ? 'Pause' : 'Play'; });
  let photo = q.has('photo');
  button('Camera', () => { photo = !photo; show.photo = photo ? PHOTO : null; show.draw(); });
  // how finely it is drawn: a slow computer can halve it
  let part = +(q.get('w') || 1);
  const size = () => { show.view.resize(); if (!q.has('still')) { show.view.renderer.setPixelRatio(part); show.view.renderer.setSize(innerWidth, innerHeight, false); } };
  const fine = button(part < 1 ? 'Half detail' : 'Full detail', () => { part = part < 1 ? 1 : 0.5; fine.textContent = part < 1 ? 'Half detail' : 'Full detail'; size(); show.draw(); });
  fine.title = 'Half detail runs faster on a slow computer';
  const rate = document.createElement('span');
  rate.title = 'Pictures a second on this computer';
  bar.append(rate);
  if (q.has('still')) document.body.classList.add('still');
  size();
  addEventListener('resize', () => { size(); show.draw(); });
  show.photo = photo ? PHOTO : null;
  show.bare = q.has('bare');
  show.dress(look);
  show.seek(+(q.get('at') || 430));
  wear(look);
  wait.hidden = true;
  addEventListener('hashchange', () => { if (LOOKS[location.hash.slice(1)]) wear(location.hash.slice(1)); });
  let last = 0, spare = 0, frames = 0, since = 0;
  requestAnimationFrame(function tick(now) {
    requestAnimationFrame(tick);
    spare = Math.min(0.1, spare + (now - last) / 1000);
    last = now;
    frames++;
    if (now - since > 1000) { rate.textContent = `${Math.round((frames * 1000) / (now - since))} fps`; since = now; frames = 0; }
    if (!playing) return;
    const steps = Math.min(3, Math.floor(spare * 60));
    spare -= steps / 60;
    if (steps) show.step(steps);
  });
  window.ready = true;
})();
