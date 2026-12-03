const { run, sleep } = require('./harness.cjs');

run(
  'ace-high',
  async (page, { shot }) => {
    await page.evaluate(() => (location.hash = '/play/ace-high'));
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Ace High');
    await shot('start');

    // ---- 1. Hand evaluation.
    const cases = [
      ['A♠ K♠ Q♠ J♠ 10♠', 'sflush'],
      ['A♥ 2♠ 3♣ 4♦ 5♥', 'straight'],
      ['10♥ J♠ Q♣ K♦ A♥', 'straight'],
      ['J♥ Q♠ K♣ A♦ 2♥', 'high'],
      ['2♥ 2♠ 2♣ 2♦ 9♥', 'quads'],
      ['3♥ 3♠ 3♣ 9♦ 9♥', 'fullhouse'],
      ['2♥ 7♥ 9♥ J♥ K♥', 'flush'],
      ['5♥ 5♠ 5♣ K♦', 'trips'],
      ['5♥ 5♠ 9♣ 9♦ A♥', 'twopair'],
      ['5♥ 5♠ 9♣ K♦', 'pair'],
      ['5♥ 9♣ K♦', 'high'],
      ['7♦', 'high'],
      ['2♥ 3♥ 4♥ 5♥', 'high'], // four-card "straight flush" is not a hand
    ];
    const evals = await page.evaluate((cases) => cases.map(([spec]) => window.__aceHigh.evaluate(spec)), cases);
    let bad = 0;
    cases.forEach(([spec, want], i) => {
      const got = evals[i];
      const ok = got.type === want;
      if (!ok) bad++;
      console.log(`${ok ? 'ok ' : 'BAD'} ${spec.padEnd(20)} -> ${got.type.padEnd(9)} scoring ${got.scoring.join(' ')}`);
    });
    if (bad) throw new Error(`${bad} evaluation errors`);

    // ---- 2. Scoring maths.
    const sc = await page.evaluate(() => {
      const A = window.__aceHigh;
      const r = (x) => ({ total: x.total, points: x.points, mult: x.mult, events: x.events.length });
      return {
        pairKings: r(A.score('K♥ K♠ 3♣')), // (10 + 10 + 10) × 2 = 60
        pairPenny: r(A.score('K♥ K♠ 3♣', ['penny'])), // 30 × 6 = 180
        mixedOrder: r(A.score('5♥ 5♠ 5♣ 9♦ 9♥', ['triple', 'penny'])), // FH: 40+5+5+5+9+9=73, mult (5+4)*2 = 18 -> 1314
        lowrider: r(A.score('3♥ 3♠', ['lowrider'])), // (10+6) × (2+8) = 160
        prism: r(A.score('2♥ 3♠ 4♣ 5♦ 6♥', ['prism'])), // straight 30+20=50 × 4×2=8 -> 400
        feather: r(A.score('A♥', ['feather'])), // high 5+11 = 16 × 2 = 32
        eclipse: r(A.score('K♥ K♠', [], { boss: 'eclipse', eclipse: 1 })), // hearts dead: (10+10) × 2 = 40
        mask: r(A.score('K♥ K♠', [], { boss: 'mask' })), // 10 × 2 = 20
        closerLast: r(A.score('K♥ K♠', ['closer'], { hands: 1 })), // 30 × 5 = 150
        closerNot: r(A.score('K♥ K♠', ['closer'], { hands: 2 })), // 60
      };
    });
    console.log('scores:', JSON.stringify(sc));
    const expect = { pairKings: 60, pairPenny: 180, mixedOrder: 1314, lowrider: 160, prism: 400, feather: 32, eclipse: 40, mask: 20, closerLast: 150, closerNot: 60 };
    for (const [k, v] of Object.entries(expect)) if (sc[k].total !== v) throw new Error(`score ${k}: got ${sc[k].total}, want ${v}`);

    // ---- 3. Bot runs (balance + robustness).
    const t0 = Date.now();
    const bot = await page.evaluate(() => window.__aceHigh.autoplay(60));
    const dist = {};
    for (const r of bot) dist[r.round] = (dist[r.round] || 0) + 1;
    console.log(`bot 300 runs in ${Date.now() - t0}ms; rounds reached (9 = win):`, JSON.stringify(dist));
    const winners = bot.filter((r) => r.round === 9).slice(0, 3).map((r) => r.charms.join(','));
    console.log('sample winning charms:', winners);
    if (bot.some((r) => r.round < 1)) throw new Error('bot run got stuck');

    // ---- 4. UI flow.
    await page.getByRole('button', { name: 'How to play' }).click();
    await shot('help');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.getByRole('button', { name: 'New run' }).click();
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Small Table');
    await shot('intro');
    await page.getByRole('button', { name: 'Deal' }).click();
    await sleep(500);
    const handCount = await page.locator('.ah-hand .ah-card').count();
    console.log('cards in hand:', handCount);
    await shot('table');
    // Select with keys 1 and 2, check the preview, then play.
    await page.keyboard.press('1');
    await page.keyboard.press('2');
    console.log('preview:', (await page.locator('.ah-calc').innerText()).replace(/\s+/g, ' '));
    // Choose a real pair if there is one, to see the animation with charms later.
    await page.keyboard.press('Escape');
    const best = await page.evaluate(() => {
      const st = window.__aceHigh.state;
      const byRank = {};
      for (const id of st.hand) (byRank[st.deck[id].r] ||= []).push(id);
      const pair = Object.values(byRank).find((g) => g.length >= 2);
      return pair ? pair.slice(0, 2) : st.hand.slice(0, 1);
    });
    for (const id of best) await page.locator(`.ah-hand .ah-card[data-id="${id}"]`).click();
    await page.getByRole('button', { name: 'Play hand' }).click();
    await sleep(900);
    await shot('scoring');
    await page.waitForFunction(() => !document.querySelector('.ah-played'), null, { timeout: 15000 });
    console.log('after play:', JSON.stringify(await page.evaluate(() => ({ score: window.__aceHigh.state.t.score, hands: window.__aceHigh.state.t.hands, hand: window.__aceHigh.state.hand.length, ui: document.querySelector('.ah-score__value').textContent }))));
    // Discard 3 cards with the D key.
    await page.keyboard.press('1');
    await page.keyboard.press('2');
    await page.keyboard.press('3');
    await page.keyboard.press('d');
    await sleep(500);
    console.log('after discard:', JSON.stringify(await page.evaluate(() => ({ discards: window.__aceHigh.state.t.discards, hand: window.__aceHigh.state.hand.length }))));
    // Sort by suit.
    await page.keyboard.press('s');
    console.log('sort button:', await page.locator('.ah-actions .ah-small').textContent());
    // Deck view.
    await page.getByRole('button', { name: 'Deck', exact: true }).click();
    await shot('deck');
    console.log('deck faded:', await page.locator('.ah-deck .is-gone').count(), 'of', await page.locator('.ah-deck .ah-card').count());
    await page.getByRole('button', { name: 'Close' }).click();

    // Force a win: give the state a huge score need of 1 and play.
    await page.evaluate(() => {
      const A = window.__aceHigh;
      A.state.t.target = 1;
      A.render();
    });
    await page.keyboard.press('1');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Table beaten!', { timeout: 15000 });
    await shot('cashout');
    console.log('cashout:', (await page.locator('.kit-overlay:not([hidden])').innerText()).replace(/\s+/g, ' '));
    await page.getByRole('button', { name: 'To the shop' }).click();
    await page.evaluate(() => {
      window.__aceHigh.state.money = 30;
      window.__aceHigh.render();
    });
    await shot('shop');
    // Buy everything affordable.
    const buys = page.locator('.ah-offer__buy:not([disabled])');
    let bought = 0;
    while ((await buys.count()) > 0 && bought < 6) {
      await buys.first().click();
      bought++;
    }
    console.log('bought', bought, 'money', await page.evaluate(() => window.__aceHigh.state.money), 'charms', await page.evaluate(() => window.__aceHigh.state.charms.map((c) => c.id).join(',')));
    await page.getByRole('button', { name: /^Reroll/ }).click();
    console.log('after reroll offers:', await page.locator('.ah-offer').count(), 'money', await page.evaluate(() => window.__aceHigh.state.money));
    // Hover a charm for its tooltip.
    await page.locator('.ah-charms .ah-charm').first().hover();
    await shot('shop-tip');
    // Sell one.
    const before = await page.evaluate(() => window.__aceHigh.state.charms.length);
    await page.locator('.ah-charm__sell').first().click();
    console.log('charms before/after sell:', before, await page.evaluate(() => window.__aceHigh.state.charms.length));
    await page.getByRole('button', { name: /Next table/ }).click();
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Big Table');

    // ---- 5. Persistence: reload mid-intro and continue.
    await page.reload();
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Ace High');
    await page.getByRole('button', { name: /^Continue/ }).click();
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Big Table');
    await page.getByRole('button', { name: 'Deal' }).click();
    await sleep(400);
    console.log('continued: round', await page.evaluate(() => `${window.__aceHigh.state.round}/${window.__aceHigh.state.table}`), 'charms', await page.locator('.ah-charms .ah-charm:not(.ah-charm--empty)').count());

    // ---- 6. Lose: one hand left, target unreachable.
    await page.evaluate(() => {
      const A = window.__aceHigh;
      A.state.t.target = 1e9;
      A.state.t.hands = 1;
      A.render();
    });
    await page.keyboard.press('1');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Busted', { timeout: 15000 });
    await shot('busted');
    console.log('busted:', (await page.locator('.kit-overlay:not([hidden])').innerText()).replace(/\s+/g, ' '));
    console.log('saved run cleared:', await page.evaluate(() => localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith('run')) || 'x')));

    // ---- 7. Boss intro + eclipse visuals.
    await page.getByRole('button', { name: 'New run' }).click();
    await page.evaluate(() => {
      const A = window.__aceHigh;
      const st = A.state;
      st.table = 2;
      st.boss = 'eclipse';
      st.charms = [{ id: 'penny' }, { id: 'snowball', n: 3 }, { id: 'glass' }, { id: 'compass' }, { id: 'sleeve' }];
    });
    await page.evaluate(() => window.__aceHigh.render());
    await page.getByRole('dialog').getByRole('button', { name: 'Hands' }).click();
    await page.getByRole('button', { name: 'Close' }).click();
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Round 1 of 8');
    await shot('boss-intro');
    await page.getByRole('button', { name: 'Deal' }).click();
    await sleep(500);
    console.log('boss hands (glass -1):', await page.evaluate(() => window.__aceHigh.state.t.hands), 'debuffed cards shown:', await page.locator('.ah-hand .is-debuffed').count());
    // Play a 5-card hand to see charms animate.
    for (const k of ['1', '2', '3', '4', '5']) await page.keyboard.press(k);
    await page.keyboard.press('Enter');
    await sleep(1800);
    await shot('boss-scoring');
    await page.waitForFunction(() => !document.querySelector('.ah-played'), null, { timeout: 20000 });
    // Leave mid-animation must not throw.
    for (const k of ['1', '2']) await page.keyboard.press(k);
    await page.keyboard.press('Enter');
    await sleep(300);
    await page.mouse.move(40, 40); await page.getByRole('button', { name: 'Back to menu' }).click();
    await page.waitForSelector('.hero');
    await sleep(2500);
  },
  { query: '?debug' },
);
