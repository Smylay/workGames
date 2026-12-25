// Winning a foal's trust in Hock and Hoof, in the browser: from the yard with the keys, in practice, and on a phone.
const assert = require('assert');
const { run } = require('./harness.cjs');
const { args, open, button, text, horse } = require('./hock-page.cjs');

/** Walk up to the foal with the keys, stopping for its signs, until this is so. */
const approach = (page, until, most = 130) => page.evaluate(({ until: src, most: secs }) => {
  const send = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
  const done = new Function('t', `return ${src}`);
  const held = {};
  const hold = (code, on) => !!held[code] !== on && ((held[code] = on), send(on ? 'keydown' : 'keyup', code));
  let i = 0;
  for (; i < secs * 60 && G.mode === 'ride' && !done(G.play.t); i++) {
    const { t } = G.play;
    const g = t.gap();
    const calm = t.fear < 0.3 && t.doing !== 'off' && t.doing !== 'come';
    hold('ArrowUp', t.reached < 3 && calm && g.body > 0.7 && Math.sin(t.time) > -0.4);
    hold('ArrowDown', t.reached >= 3 && g.nose < 1.5);
    hold('Space', g.body < 4 || t.reached > 1);
    G.step(1 / 60, false);
  }
  for (const code of Object.keys(held)) hold(code, false);
  return i / 60;
}, { until, most });
const says = (page) => page.evaluate(() => (document.querySelector('.hh-say, .hh-hint') || {}).textContent || '');

const whole = run('hock-friends', async (page, { shot }) => {
  await open(page);
  await button(page, 'Open the yard');
  assert(!(await page.$('.hh-job:has(strong:text-is("Make friends"))')), 'no foal, no such job');
  // a mare and her foal of a few weeks
  await page.evaluate(() => {
    const { Yard } = G.H;
    const { yard } = G.page;
    const dam = yard.horses[0];
    const { talent, seed } = dam;
    const foal = Yard.make(yard.day, { id: 'fig', name: 'Fig', seed: 21, sex: 'f', coat: 'chestnut', years: 0.25, trust: 0.12, schooling: 0, fitness: 0.2, talent: { ...talent, bold: 0.7 } });
    foal.from = { dam: { id: dam.id, name: dam.name }, sire: { id: 'x', name: 'Rook' } };
    yard.horses.push(foal);
    yard.offers = Yard.offers(yard);
    G.page.save();
    G.page.open('fig');
    return seed;
  });
  await page.evaluate(() => (go(0.4), look()));
  await shot('foal-page');
  await page.click('.hh-job:has(strong:text-is("Make friends"))');
  assert.strictEqual(await text(page, '.kit-title'), 'Making friends', 'the first time explains itself');
  await page.evaluate(() => look());
  await shot('how');
  await button(page, 'Start');
  await page.evaluate(() => (go(0.5), look()));
  await shot('there');
  assert(await page.evaluate(() => G.play.t.gap().body > 5 && G.view.actors.length === 2), 'the foal some way off, and its mother');

  // straight at it: it says so, and off it goes
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowUp' }));
    for (let i = 0; i < 1500 && !(G.play.t.signs[G.play.t.first] > 0.9); i++) G.step(1 / 60, false);
    G.play.readouts(1);
    look();
  });
  await shot('worried');
  assert(/Stand still, or step back/.test(await page.evaluate(() => document.querySelector('.hh-hud').textContent)), await says(page));
  const off = await page.evaluate(() => {
    const was = { ...G.view.horse.at };
    for (let i = 0; i < 1500 && !G.play.t.spooks; i++) G.step(1 / 60, false);
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowUp' }));
    go(2.4);
    look();
    return { spooks: G.play.t.spooks, went: Math.hypot(G.view.horse.at.x - was.x, G.view.horse.at.z - was.z) };
  });
  assert(off.spooks === 1 && off.went > 3, JSON.stringify(off));
  await shot('off');

  // and now properly
  await approach(page, "t.doing === 'sniff'");
  const hand = await page.evaluate(() => {
    const { rig } = G.view;
    G.play.t.hand = true;
    const T = window.THREE;
    const nose = rig.carry('head', new T.Vector3(...rig.anchors.muzzle)).applyMatrix4(rig.group.matrixWorld);
    const h = G.view.scene.children.find((m) => m.isMesh && m.geometry.attributes.position.count > 300 && m.visible && m.position.y > 0.5 && m.position.distanceTo(nose) < 0.8);
    return h ? h.position.distanceTo(nose) : 9;
  });
  assert(hand < 0.45, `her hand is by its nose: ${hand}`);
  await page.evaluate(() => look());
  await shot('sniff');
  await approach(page, 't.over');
  await page.evaluate(() => (go(1.4), look()));
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  await shot('done');
  assert.strictEqual(await text(page, '.kit-title'), 'It sniffed your hand');
  assert(/Trust/.test(await text(page, '.hh-gains')));
  await button(page, 'Back to the yard');
  const fig = await horse(page, 'fig');
  assert(fig.learnt === 2 && fig.trust > 0.2, JSON.stringify(fig));
  assert(/scratch its neck/.test(await text(page, '.hh-yard')), 'and the next thing is the next thing');
  assert(await page.evaluate(() => G.page.yard.done.length === 1));

  // an old friend follows her
  await page.evaluate(() => {
    const x = G.page.yard.horses.find((h) => h.id === 'fig');
    Object.assign(x, { learnt: 3, trust: 0.7 });
    G.page.yard.done = [];
    G.page.open('fig');
  });
  await page.click('.hh-job:has(strong:text-is("Make friends"))');
  await approach(page, 't.reached === 3');
  await page.evaluate(() => (go(1.5), look()));
  await shot('scratch');
  await approach(page, 't.followed > 2.5 || t.over');
  await page.evaluate(() => (G.view.frame(1 / 60), 0));
  await shot('follow');
  await approach(page, 't.over');
  await page.evaluate(() => go(1.4));
  assert.strictEqual(await text(page, '.kit-title'), 'It followed you');
  await button(page, 'Back to the yard');

  // practice, and leaving in the middle of it: her hand does not stay behind
  await button(page, 'Menu').catch(() => 0);
  await page.evaluate(() => (G.page.leave(), (G.prefs.what = 'trust'), G.practice()));
  await button(page, 'Go and meet it');
  const meshes = await page.evaluate(() => (go(0.5), G.view.scene.children.length));
  await page.keyboard.press('Escape');
  assert(/It will wait/.test(await text(page, '.kit-overlay')), 'paused');
  await button(page, 'Stop');
  assert(await page.evaluate((n) => G.view.scene.children.length < n + 1 && !document.querySelector('.hh-bench').children.length, meshes));
  await page.evaluate(() => ((G.prefs.seen = true), G.begin('ring', { free: true }), go(0.5)));
  assert(await page.evaluate(() => G.rider && !/is-foot|is-hands/.test(document.querySelector('.hh-hud').className)));
}, { args, query: '?debug' });

const phone = run('hock-friends-phone', async (page, { shot }) => {
  await open(page);
  await page.evaluate(() => ((G.prefs.seenTrust = true), (G.prefs.what = 'trust')));
  await button(page, 'Practice');
  await button(page, 'Go and meet it');
  await page.evaluate(() => go(0.4));
  // a finger held on Closer walks, and lifting it stops
  const press = (label, secs) => page.evaluate(([name, t]) => {
    const b = [...document.querySelectorAll('.hh-tool')].find((x) => x.textContent.includes(name));
    b.setPointerCapture = () => {};
    b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 5 }));
    go(t);
    b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 5 }));
  }, [label, secs]);
  const gap = () => page.evaluate(() => G.play.t.gap().body);
  const was = await gap();
  await press('Closer', 2);
  const now = await gap();
  assert(was - now > 1.2, `${was} to ${now}`);
  await page.evaluate(() => go(1));
  const { x, z } = await page.evaluate(() => G.play.t.you);
  await page.evaluate(() => go(0.5));
  assert.deepStrictEqual(await page.evaluate(() => G.play.t.you), { x, z }, 'she stands still');
  await press('Hold out a hand', 1);
  // a finger on the picture, drawn sideways, walks round it
  const round = await page.evaluate(() => {
    G.play.pointer('down', 0, 0);
    G.play.pointer('move', 0.3, 0);
    const was = { ...G.play.t.you };
    go(1);
    G.play.pointer('up', 0.3, 0);
    return Math.hypot(G.play.t.you.x - was.x, G.play.t.you.z - was.z);
  });
  assert(round > 0.5, `${round}`);
  await page.evaluate(() => look());
  await shot('up');
  const fits = await page.evaluate(() => [...document.querySelectorAll('.hh-tool')].every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.height >= 44; }));
  assert(fits, 'the buttons fit');
}, { args, query: '?debug', device: 'Pixel 7' });

Promise.all([whole, phone]);
