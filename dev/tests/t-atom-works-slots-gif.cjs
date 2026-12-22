// The Shipyards: solution slots (several designs per puzzle) and GIF export.
const { run } = require('./harness.cjs');
const fs = require('fs');
const SOL = require('./atom-works-solutions.cjs');

const PREFIX = 'workgames:game:atom-works:';

run(
  'aw-slots-gif',
  async (page, { shot }) => {
    const A = (fn, arg) => page.evaluate(fn, arg);
    const check = (ok, what, extra) => {
      if (!ok) throw new Error(`${what}${extra === undefined ? '' : `: ${JSON.stringify(extra)}`}`);
      console.log(`ok  ${what}`);
    };
    const side = (label) => page.locator(`.aw-side button:text-is("${label}")`);
    const dialog = (label) => page.locator(`.kit-overlay:not([hidden]) button:text-is("${label}")`);
    const slotState = () => A(() => ({ ...window.__atomWorks.slots, names: window.__atomWorks.slots.list.map((s) => s.name), arms: window.__atomWorks.design.arms.length }));

    await page.evaluate(() => (location.hash = '/play/atom-works'));
    await page.waitForFunction(() => window.__atomWorks);

    // ---- migration: a design saved before slots (sol:<id>) becomes slot 1
    await A(([prefix, sol]) => {
      localStorage.removeItem(`${prefix}slots:water`);
      localStorage.setItem(`${prefix}sol:water`, JSON.stringify(sol));
    }, [PREFIX, { arms: [], glyphs: [], tracks: [], ...SOL.water }]);
    // Reopen on water so the game reads it from storage itself (the debug loader would overwrite it).
    await A((prefix) => localStorage.setItem(`${prefix}last`, JSON.stringify('water')), PREFIX);
    await page.reload();
    await page.waitForFunction(() => window.__atomWorks && window.__atomWorks.design);
    let st = await slotState();
    const solKey = await A((prefix) => localStorage.getItem(`${prefix}sol:water`), PREFIX);
    check(st.list.length === 1 && st.names[0] === "Design 1" && st.arms === 3, "old saved design moved into slot \"Design 1\"", st);
    check(solKey === null, 'old sol: key removed after the move');
    await dialog('Back to puzzle').click();

    // ---- slots: copy, edit the copy, switch back, rename, new, delete
    await side('Copy').click();
    st = await slotState();
    check(st.list.length === 2 && st.active === 1 && st.names[1] === 'Design 1 copy' && st.arms === 3, 'Copy makes a second slot with the same design', st.names);
    await side('Clear').click();
    check((await slotState()).arms === 0, 'Clear empties only the copy');
    await page.selectOption('.aw-slots', '0');
    st = await slotState();
    check(st.active === 0 && st.arms === 3, 'switching back to slot 1 brings its design back');
    await page.selectOption('.aw-slots', '1');
    check((await slotState()).arms === 0, 'and the copy stays empty');
    await page.locator('.aw-side button[title^="Undo"]').click();
    check((await slotState()).arms === 3, 'each slot keeps its own undo history');

    await side('Rename').click();
    await page.fill('.aw-slotname', 'Cheap one');
    await page.keyboard.press('Enter');
    check((await slotState()).names[1] === 'Cheap one', 'Rename with Enter');
    await side('Rename').click();
    await page.fill('.aw-slotname', 'Nope');
    await page.keyboard.press('Escape');
    check((await slotState()).names[1] === 'Cheap one', 'Escape cancels a rename');

    await side('New').click();
    st = await slotState();
    check(st.list.length === 3 && st.active === 2 && st.arms === 0 && st.names[2] === 'Design 2', 'New adds an empty "Design 2" after the current one', st.names);

    // ---- solve in slot 1: the score is kept with that slot
    await page.selectOption('.aw-slots', '0');
    await side('Finish').click();
    await page.waitForSelector('.kit-overlay:not([hidden]) .kit-title');
    st = await slotState();
    check(st.list[0].score && st.list[0].score.cycles === 43, 'solving records the score on the slot', st.list[0].score);
    const optionText = await page.locator('.aw-slots option').first().textContent();
    check(optionText === 'Design 1 · 43 cyc', 'the slot list shows its cycles', optionText);
    await shot('solved');

    // ---- GIF from the solved screen
    const t0 = Date.now();
    await dialog('Save as GIF').click();
    await page.waitForSelector('.kit-overlay:not([hidden]) img.aw-gif', { timeout: 60000 });
    const gifMs = Date.now() - t0;
    const info = await A(async () => {
      const g = window.__atomWorks.lastGif;
      const img = document.querySelector('img.aw-gif');
      await img.decode();
      const out = { w: g.w, h: g.h, frames: g.frames, cycles: g.cycles, done: g.done, size: g.blob.size, name: g.fileName, summary: g.summary, imgW: img.naturalWidth };
      if (typeof ImageDecoder !== 'undefined') {
        const dec = new ImageDecoder({ data: await g.blob.arrayBuffer(), type: 'image/gif' });
        await dec.tracks.ready;
        out.decodedFrames = dec.tracks.selectedTrack.frameCount;
        // The last frame should be the caption strip saying it solved (green text).
        const { image } = await dec.decode({ frameIndex: out.decodedFrames - 1 });
        const c = document.createElement('canvas');
        c.width = g.w;
        c.height = g.h;
        const ctx = c.getContext('2d');
        ctx.drawImage(image, 0, 0);
        image.close();
        const strip = ctx.getImageData(g.w - 260, g.h - 20, 250, 14).data;
        let green = 0;
        for (let i = 0; i < strip.length; i += 4) if (strip[i + 1] > 150 && strip[i] < 140 && strip[i + 2] < 150) green++;
        out.greenCaption = green;
      }
      return out;
    });
    console.log(`    GIF: ${JSON.stringify(info)} in ${gifMs} ms`);
    check(info.done && info.cycles === 43 && info.summary.startsWith('Solved · 43 cycles'), 'GIF records the whole solve', info.summary);
    check(info.imgW === info.w && info.w >= 440 && info.w <= 700, 'preview <img> decodes at the GIF size', info.w);
    check(info.size > 20000 && info.size < 3000000, 'GIF size is sensible', info.size);
    if (info.decodedFrames !== undefined) {
      check(info.decodedFrames === info.frames && info.frames > info.cycles * 2, 'Chromium decodes every frame', info.decodedFrames);
      check(info.greenCaption > 20, 'last frame has the green "Solved" caption', info.greenCaption);
    }
    check(/^shipyards-\d+-[a-z0-9-]+-43-cycles\.gif$/.test(info.name), 'file name', info.name);
    await shot('gif-ready');

    // Download
    const [download] = await Promise.all([page.waitForEvent('download'), dialog('Download GIF').click()]);
    const file = await download.path();
    const bytes = fs.readFileSync(file);
    check(download.suggestedFilename() === info.name, 'Download uses the file name', download.suggestedFilename());
    check(bytes.length === info.size && bytes.slice(0, 6).toString() === 'GIF89a', 'downloaded file is the GIF', bytes.length);

    // Copy still (PNG of the last frame)
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await dialog('Copy still').click();
    await page.waitForFunction(() => /Copied|Couldn/.test(document.querySelector('.aw-gifnote').textContent));
    const note = await page.locator('.aw-gifnote').textContent();
    check(note.startsWith('Copied'), 'Copy still reports success', note);
    const types = await A(async () => (await navigator.clipboard.read()).flatMap((item) => item.types));
    check(types.includes('image/png'), 'clipboard holds a PNG', types);
    await dialog('Close').click();

    // ---- the live board is untouched by recording
    await page.locator('.aw-side button[title^="Back to editing"]').click();
    for (let i = 0; i < 5; i++) await side('Step ▶').click();
    const before = await A(() => ({ cycle: window.__atomWorks.sim.cycle, design: JSON.stringify(window.__atomWorks.design) }));
    await A(() => window.__atomWorks.makeGif());
    await dialog('Close').click();
    const after = await A(() => ({ cycle: window.__atomWorks.sim && window.__atomWorks.sim.cycle, design: JSON.stringify(window.__atomWorks.design) }));
    check(before.cycle === 5 && after.cycle === 5 && before.design === after.design, 'recording leaves the live sim and design alone', [before.cycle, after.cycle]);
    await page.locator('.aw-side button[title^="Back to editing"]').click();

    // ---- a crash and an endless design
    await A(() => window.__atomWorks.load('delivery', { arms: [{ type: 'arm', q: 3, r: 4, dir: 3, len: 2, prog: 'GRRRRRR'.split('') }] }));
    const crashRun = await A(() => window.__atomWorks.run(100));
    check(!!crashRun.crash, 'test design crashes', crashRun);
    await A(() => window.__atomWorks.makeGif());
    let g = await A(() => ({ summary: window.__atomWorks.lastGif.summary, crash: window.__atomWorks.lastGif.crash }));
    check(g.crash && g.summary.startsWith(`Crashed at cycle ${crashRun.cycle}`), 'a crash is recorded up to the crash', g.summary);
    await dialog('Close').click();
    await A(() => window.__atomWorks.load('delivery', { arms: [{ type: 'arm', q: 3, r: 4, dir: 3, len: 2, prog: ['R'] }] }));
    const t1 = Date.now();
    await A(() => window.__atomWorks.makeGif());
    g = await A(() => ({ summary: window.__atomWorks.lastGif.summary, cycles: window.__atomWorks.lastGif.cycles, frames: window.__atomWorks.lastGif.frames, size: window.__atomWorks.lastGif.blob.size }));
    check(g.cycles === 200 && g.summary === 'First 200 cycles (not finished)', 'an endless design stops at 200 cycles', g);
    console.log(`    200-cycle GIF: ${g.frames} frames, ${Math.round(g.size / 1024)} KB, ${Date.now() - t1} ms`);
    await dialog('Close').click();

    // ---- Cancel stops a recording
    await A((sol) => window.__atomWorks.load('water', sol), SOL.water);
    const pending = A(() => window.__atomWorks.makeGif());
    await dialog('Cancel').click();
    await pending;
    check(!(await A(() => window.__atomWorks.recording)) && !(await page.locator('.kit-overlay:not([hidden])').count()), 'Cancel stops the recording and closes the dialog');

    // ---- delete (asks first), and everything survives a reload
    st = await slotState();
    const names = st.names.slice();
    await page.selectOption('.aw-slots', '2');
    await side('Delete').click();
    await dialog('Keep it').click();
    check((await slotState()).list.length === names.length, '"Keep it" keeps the slot');
    await side('Delete').click();
    await dialog('Delete').click();
    st = await slotState();
    check(st.list.length === names.length - 1 && !st.names.includes(names[2]) && st.active === 1, 'Delete removes the slot and opens the next one', st.names);
    await page.reload();
    await page.waitForFunction(() => window.__atomWorks && window.__atomWorks.design);
    const reloaded = await slotState();
    check(JSON.stringify(reloaded.names) === JSON.stringify(st.names) && reloaded.active === st.active, 'slots, names and the open slot survive a reload', reloaded.names);
    await dialog('Back to puzzle').click();
    await shot('slots-panel');
    const tooMany = await A(() => {
      for (let i = 0; i < 20; i++) document.querySelectorAll('.aw-side button').forEach((b) => b.textContent === 'New' && !b.disabled && b.click());
      return { n: window.__atomWorks.slots.list.length, disabled: [...document.querySelectorAll('.aw-side button')].find((b) => b.textContent === 'New').disabled };
    });
    check(tooMany.n === 12 && tooMany.disabled, 'at most 12 designs per puzzle', tooMany);
  },
  { query: '?debug' },
);
