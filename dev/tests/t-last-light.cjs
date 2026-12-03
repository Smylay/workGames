const { run, sleep } = require('./harness.cjs');
run('light', async (page, { shot }) => {
  const L = (fn) => page.evaluate(fn);
  const snap = () => L(() => { const X = window.__lastLight; return { state: X.state, t: Math.round(X.time), hp: Math.round(X.player.hp), maxHp: X.player.maxHp, lvl: X.level, kills: X.kills, enemies: X.enemies.length, boss: X.enemies.some((e) => e.type === 'boss'), weapons: Object.entries(X.weapons).map(([k, w]) => `${k}${w.level}`).join(' '), passives: Object.entries(X.passives).map(([k, v]) => `${k}${v}`).join(' ') }; });
  const fps = () => page.evaluate(() => new Promise((r) => { let n = 0; const s = performance.now(); const f = () => { n++; if (performance.now() - s < 2000) requestAnimationFrame(f); else r(n / 2); }; requestAnimationFrame(f); }));
  await page.evaluate(() => (location.hash = '/play/last-light'));
  await page.waitForSelector('.kit-overlay:not([hidden])');
  await page.keyboard.press('Enter');

  // Smarter autopilot: walk away from the nearby crowd, circle when clear.
  let held = new Set();
  const set = async (k, on) => { if (on && !held.has(k)) { await page.keyboard.down(k); held.add(k); } if (!on && held.has(k)) { await page.keyboard.up(k); held.delete(k); } };
  const t0 = Date.now();
  let ups = 0, shot1 = false;
  while (Date.now() - t0 < 75000) {
    const s = await L(() => {
      const X = window.__lastLight; const p = X.player; let fx = 0, fy = 0;
      for (const e of X.enemies) { const dx = p.x - e.x, dy = p.y - e.y, d2 = dx * dx + dy * dy; if (d2 < 220 * 220) { fx += dx / (d2 + 1); fy += dy / (d2 + 1); } }
      return { state: X.state, fx, fy, t: X.time };
    });
    if (s.state === 'levelup') { await page.keyboard.press('Digit1'); ups++; continue; }
    if (s.state !== 'play') break;
    let ax = s.fx, ay = s.fy;
    if (Math.hypot(ax, ay) < 1e-3) { ax = Math.cos(s.t * 0.7); ay = Math.sin(s.t * 0.7); }
    const a = Math.atan2(ay, ax);
    await set('KeyD', Math.cos(a) > 0.38); await set('KeyA', Math.cos(a) < -0.38);
    await set('KeyS', Math.sin(a) > 0.38); await set('KeyW', Math.sin(a) < -0.38);
    if (!shot1 && Date.now() - t0 > 50000) { await shot('play'); shot1 = true; }
    await sleep(60);
  }
  for (const k of [...held]) await page.keyboard.up(k);
  console.log('after ~75s autopilot:', JSON.stringify(await snap()), '| upgrades:', ups);

  // Make the player invulnerable for the rest of the checks.
  await L(() => { const p = window.__lastLight.player; p.maxHp = 1e9; p.hp = 1e9; });
  await L(() => window.__lastLight.gainXp(400));
  await page.waitForSelector('.lt-choice');
  console.log('level-up choices:', (await page.locator('.lt-choice').allInnerTexts()).map((t) => t.replace(/\n/g, ' ')).join(' || '));
  await shot('levelup');
  while ((await L(() => window.__lastLight.state)) === 'levelup') { await page.keyboard.press('Digit2'); await sleep(60); }

  await L(() => { window.__lastLight.time = 298; });
  await sleep(2600);
  console.log('boss present after 5:00:', (await snap()).boss);
  await shot('boss');

  await L(() => { window.__lastLight.time = 500; });
  for (let i = 0; i < 40; i++) { if ((await L(() => window.__lastLight.state)) === 'levelup') await page.keyboard.press('Digit1'); await sleep(200); }
  console.log('late night:', JSON.stringify(await snap()), '| fps (headless, software 2D):', await fps());
  await shot('late');

  while ((await L(() => window.__lastLight.state)) === 'levelup') { await page.keyboard.press('Digit1'); await sleep(60); }
  await L(() => { window.__lastLight.time = 598; });
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Play again', { timeout: 15000 });
  console.log('win:', (await page.locator('.kit-panel').innerText()).split('\n').filter(Boolean).slice(0, 2).join(' | '));
  await shot('win');

  await page.getByRole('button', { name: 'Play again' }).click();
  await L(() => { window.__lastLight.time = 200; window.__lastLight.player.hp = 1; });
  await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Play again', { timeout: 30000 });
  console.log('death:', (await page.locator('.kit-panel').innerText()).split('\n').filter(Boolean).slice(0, 2).join(' | '));
}, { query: '?debug' });
