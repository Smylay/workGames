const { run, sleep } = require('./harness.cjs');

const S = () => window.__siegeLine;

run(
  'siege',
  async (page, { shot }) => {
    await page.evaluate(() => (location.hash = '/play/siege-line'));
    await page.waitForSelector('.kit-overlay:not([hidden])');
    await sleep(400);
    await shot('menu');

    // ---- Controls ----------------------------------------------------------
    await page.getByRole('radio', { name: 'Easy' }).click();
    await page.keyboard.press('Enter');
    await sleep(300);
    const gold0 = await page.evaluate(() => window.__siegeLine.sides[0].gold);
    await page.locator('.sl-card').nth(0).click(); // miner
    const gold1 = await page.evaluate(() => window.__siegeLine.sides[0].gold);
    console.log('train miner: gold', Math.round(gold0), '->', Math.round(gold1), '| queue', await page.evaluate(() => window.__siegeLine.sides[0].queue.length));
    await page.keyboard.press('a');
    console.log('attack order:', await page.evaluate(() => window.__siegeLine.sides[0].command), '| button active:', await page.locator('.sl-cmd--attack.is-active').count());
    await page.keyboard.press('d');
    await page.keyboard.down('ArrowRight');
    await sleep(500);
    await page.keyboard.up('ArrowRight');
    await sleep(2500);
    await shot('early');

    // ---- Scripted player vs Easy -------------------------------------------
    await page.evaluate(() => window.__siegeLine.setSpeed(8));
    const plan = ['2', '3', '2', '4', '3', '2', '3', '4', '5'];
    let k = 0;
    let lastLog = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < 240000) {
      const s = await page.evaluate(() => {
        const L = window.__siegeLine;
        const mine = L.units.filter((u) => u.team === 0 && !u.dead);
        return {
          state: L.state,
          time: L.time,
          gold: L.sides[0].gold,
          miners: mine.filter((u) => u.type === 'miner').length + L.sides[0].queue.filter((q) => q.type === 'miner').length,
          army: mine.filter((u) => u.type !== 'miner').length,
          queue: L.sides[0].queue.length,
          myHp: L.sides[0].castleHp,
          foeHp: L.sides[1].castleHp,
          foeArmy: L.units.filter((u) => u.team === 1 && !u.dead && u.type !== 'miner').length,
          cmd: L.sides[0].command,
        };
      });
      if (s.state !== 'playing') break;
      if (s.queue < 3) {
        if (s.miners < 6 && s.gold >= 150) await page.keyboard.press('1');
        else if (s.miners >= 6 && s.gold >= 150) {
          await page.keyboard.press(plan[k % plan.length]);
          k++;
        }
      }
      if (s.miners >= 5 && s.gold > 520 && s.time > 60) {
        await page.locator('.sl-upgrade').first().click().catch(() => {});
      }
      if (s.army >= 14 && s.cmd !== 'attack') await page.keyboard.press('a');
      if (s.army < 5 && s.cmd === 'attack') await page.keyboard.press('d');
      if (s.time - lastLog > 60) {
        lastLog = s.time;
        console.log(`t=${Math.round(s.time)}s gold=${Math.round(s.gold)} miners=${s.miners} army=${s.army} foeArmy=${s.foeArmy} castles ${Math.round(s.myHp)} vs ${Math.round(s.foeHp)} cmd=${s.cmd}`);
        await page.keyboard.press('Space');
        await shot(`battle-${Math.round(s.time)}`);
      }
      await sleep(120);
    }
    await page.waitForSelector('.kit-overlay:not([hidden])', { timeout: 10000 });
    console.log('result vs easy:', (await page.locator('.kit-panel').innerText()).split('\n').slice(0, 2).join(' | '), '| game time', Math.round(await page.evaluate(() => window.__siegeLine.time)), 's');
    await shot('result');

    // ---- Passive player vs Hard: the computer must attack and win ------------
    await page.getByRole('radio', { name: 'Hard' }).click();
    await page.getByRole('button', { name: /again/ }).click();
    await page.evaluate(() => window.__siegeLine.setSpeed(10));
    const t1 = Date.now();
    let firstAttack = null;
    while (Date.now() - t1 < 200000) {
      const s = await page.evaluate(() => ({ state: window.__siegeLine.state, time: window.__siegeLine.time, cmd: window.__siegeLine.sides[1].command, hp: window.__siegeLine.sides[0].castleHp }));
      if (s.cmd === 'attack' && firstAttack == null) firstAttack = s.time;
      if (s.state !== 'playing') break;
      await sleep(250);
    }
    const end = await page.evaluate(() => ({ state: window.__siegeLine.state, time: window.__siegeLine.time, hp: window.__siegeLine.sides[0].castleHp }));
    console.log('passive vs hard: first enemy attack at', firstAttack == null ? 'never' : `${Math.round(firstAttack)}s`, '| state', end.state, '| game time', Math.round(end.time), 's | my castle', Math.round(end.hp));
    await shot('passive-end');
  },
  { query: '?debug' },
);
