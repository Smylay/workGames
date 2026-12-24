const { run, sleep } = require('./harness.cjs');

const GPU_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

// The look of the thing: every road has its own drawing style, custom roads can pick any of them
// (manga is only there), and none of that touches road codes or best scores from before it existed.
const OLD_CODE = 'FL1.eyJuYW1lIjoiT2xkIFJvYWQiLCJzY2VuZXJ5IjoicmVkbWVzYSIsImxhbmVzIjo1LCJsYW5lVyI6My43LCJiZW5kcyI6Nywic2hhcnBuZXNzIjowLjUsImhpbGxIZWlnaHQiOjI0LCJoaWxsU3BhY2luZyI6NTAwMCwic2lnaHQiOjcyMCwic3RhcnRLbWgiOjE1MCwibWF4S21oIjozMjAsInJhbXBLbSI6NiwiY3Jhc2hPdmVybGFwIjowLjcsImRlbnNpdHkiOjkuNSwidHJhZmZpY01pbiI6ODAsInRyYWZmaWNNYXgiOjEyMCwiY2hhbmdlcyI6My41LCJzaWduYWwiOjEuNSwiY2hhbmdlVGltZSI6MiwiZnJlZUxhbmVzIjoxLCJ0dW5uZWxzS20iOjAsIndvcmtzS20iOjQsImZvcmtzS20iOjMuNSwiZm9ya1dpZHRoIjozNSwiZm9ya0xlbmd0aCI6NjAwLCJtaXgiOnsiY2FyIjoxNCwiaGF0Y2giOjYsImVzdGF0ZSI6Niwic3V2IjoxMiwidGF4aSI6MCwidmFuIjo4LCJwaWNrdXAiOjE2LCJib3giOjgsImxvcnJ5IjoxNiwidGFua2VyIjo4LCJjb2FjaCI6MywiY2FyYXZhbiI6M319';

run(
  'fl-art',
  async (page, { shot }) => {
    await page.evaluate(() => (location.hash = '/play/fast-lane'));
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Fast Lane');

    // 1. Five roads, five styles, and the menus follow.
    const roads = await page.evaluate(() => {
      const F = window.__fastLane;
      return F.maps.map((id) => {
        F.start(id, { seed: 3, auto: true });
        return { id, look: F.look, theme: document.querySelector('.fl').closest('[data-look]')?.dataset.look };
      });
    });
    console.log('styles:', JSON.stringify(roads));
    if (new Set(roads.map((r) => r.look)).size !== 5) throw new Error('two roads share a drawing style');
    if (roads.some((r) => r.look === 'manga')) throw new Error('manga should only be a custom road option');
    for (const r of roads) if (r.theme !== r.look) throw new Error(`${r.id}: the menus are in ${r.theme}, the road in ${r.look}`);

    // 2. A road code made before art styles existed still loads, unchanged, and keeps its best score.
    const old = await page.evaluate((code) => {
      const F = window.__fastLane;
      const c = F.cleanCustom(F.parseCode(code));
      const styles = F.arts.filter((id) => id !== 'match').map((art) => {
        const d = F.cleanCustom({ ...c, art });
        const back = F.cleanCustom(F.parseCode(F.customCode(d)));
        return { art, key: F.customKey(d), back: back.art };
      });
      return { same: F.customCode(c) === code, key: F.customKey(c), art: c.art, lanes: c.lanes, bogus: F.cleanCustom({ ...c, art: 'nonsense' }).art, styles };
    }, OLD_CODE);
    console.log('old code:', JSON.stringify(old));
    if (!old.same || old.lanes !== 5 || old.art || old.bogus) throw new Error('an old road code no longer loads as it was');
    if (old.key !== 'custom:48o2xj') throw new Error('the record key of an old custom road has changed, so its best score is lost');
    if (!old.styles.some((x) => x.art === 'manga')) throw new Error('no manga style for custom roads');
    for (const x of old.styles) {
      if (x.back !== x.art) throw new Error(`${x.art} is lost in a road code`);
      if (x.key !== old.key) throw new Error(`choosing ${x.art} should not start a new best score`);
    }

    // 3. Pick manga in the Road maker and drive it.
    await page.evaluate(() => (location.hash = '/'));
    await page.waitForSelector('.hero');
    await page.evaluate(() => (location.hash = '/play/fast-lane'));
    await page.waitForSelector('.kit-overlay:not([hidden]) >> text=Fast Lane');
    await page.evaluate(() => window.__fastLane.setView('cockpit'));
    await page.click('.fl-edit');
    await page.waitForSelector('.fl-editor');
    await page.getByRole('combobox', { name: 'Art style' }).selectOption('manga');
    await page.click('.kit-overlay button:has-text("Drive")');
    await sleep(1500);
    const drive = await page.evaluate(() => {
      const F = window.__fastLane;
      return { look: F.look, saved: F.custom.art, theme: document.querySelector('.fl').closest('[data-look]')?.dataset.look, state: F.state, cockpit: !document.querySelector('.ck').hidden, still: !!document.querySelector('.ck .is-still'), scale: F.scale };
    });
    console.log('manga road:', JSON.stringify(drive));
    await shot('manga');
    if (drive.look !== 'manga' || drive.theme !== 'manga' || drive.saved !== 'manga' || drive.state !== 'running') throw new Error('the manga style was not used');
    if (!drive.cockpit || drive.still) throw new Error('the cockpit should be up, with a live mirror');

    // 4. The interior belongs to the cockpit camera only.
    await page.keyboard.press('c');
    await sleep(600);
    if (await page.evaluate(() => !document.querySelector('.ck').hidden)) throw new Error('the interior is still up in another view');
  },
  { args: GPU_ARGS, query: '?debug', viewport: { width: 1100, height: 700 } },
);
