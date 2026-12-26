// The page: buttons for the looks, pause, and the address for pictures (?look=survey&at=560&photo=1&still),
// or just #survey.
(() => {
  const q = new URLSearchParams(location.search);
  const canvas = document.getElementById('view'), hud = document.getElementById('hud'), bar = document.getElementById('bar');
  const show = (window.show = window.makeShow(window.THREE, canvas, hud));
  const names = { blockout: 'As it is now', survey: 'Survey', marquetry: 'Marquetry', paint: 'Wet Paint', scratch: 'Scratchboard', heat: 'Heat' };
  const asked = q.get('look') || location.hash.slice(1);
  let look = names[asked] ? asked : 'survey';
  let playing = !q.has('still') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const size = () => show.view.resize();
  const PHOTO = { along: 4.6, side: 3.1, up: 0.25, lookAlong: -0.1, lookUp: 0.05, fov: 42 };
  function wear(id) {
    look = id;
    show.dress(id);
    for (const b of bar.querySelectorAll('[data-look]')) b.classList.toggle('on', b.dataset.look === id);
    show.draw();
  }
  const button = (text, on, attrs = {}) => { const b = document.createElement('button'); b.textContent = text; Object.assign(b.dataset, attrs); b.onclick = on; bar.append(b); return b; };
  for (const [id, name] of Object.entries(names)) button(name, () => wear(id), { look: id });
  const pause = button(playing ? 'Pause' : 'Play', () => { playing = !playing; pause.textContent = playing ? 'Pause' : 'Play'; });
  let photo = q.has('photo');
  button('Camera', () => { photo = !photo; show.photo = photo ? PHOTO : null; show.draw(); });
  const rate = document.createElement('span');
  rate.title = 'Pictures a second on this computer';
  bar.append(rate);
  if (q.has('still')) document.body.classList.add('still');
  size();
  addEventListener('resize', () => { size(); show.draw(); });
  show.photo = photo ? PHOTO : null;
  show.seek(+(q.get('at') || 430));
  wear(look);
  addEventListener('hashchange', () => { if (names[location.hash.slice(1)]) wear(location.hash.slice(1)); });
  let last = 0, spare = 0, frames = 0, since = 0;
  requestAnimationFrame(function tick(now) {
    requestAnimationFrame(tick);
    spare = Math.min(0.1, spare + (now - last) / 1000);
    last = now;
    frames++;
    if (now - since > 1000) { rate.textContent = `${Math.round((frames * 1000) / (now - since))} fps`; since = now; frames = 0; }
    if (!playing) return;
    let steps = 0;
    while (spare > 1 / 60 && steps++ < 3) { spare -= 1 / 60; show.step(); }
  });
  window.ready = true;
})();
