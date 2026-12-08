// Brinkhold: a saved siege that cannot be resumed (made by an older version, or unreadable) is said so, not dropped silently;
// a good one still comes straight back.
const { run, sleep } = require('./harness.cjs');

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}
const KEY = 'workgames:game:brinkhold:save';

run(
  'brinkhold-oldsave',
  async (page, { shot }) => {
  const T = (fn, arg) => page.evaluate(fn, arg);
  const overlay = '.kit-overlay:not([hidden])';
  const open = async (save) => {
    await T(([k, v]) => (v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v))), [KEY, save]);
    await T(() => (location.hash = '/'));
    await page.waitForFunction(() => !window.__brinkhold);
    await T(() => (location.hash = '/play/brinkhold'));
    await page.waitForSelector(`${overlay} .bh-newgame, .kit-toast`);
    await sleep(300);
  };
  /** What the new-siege dialog says about a save it could not resume (or the toast of one that came back). */
  const toastText = () => T(() => Array.from(document.querySelectorAll('.bh-note, .kit-toast')).map((t) => t.textContent).join('|'));

  // ---- no save: the plain new-siege dialog, no note
  await open(null);
  check((await page.locator(`${overlay} .bh-newgame`).count()) === 1, 'with no save the new-siege dialog should open');
  check(!(await toastText()), `with no save there should be no note (${await toastText()})`);

  // ---- a v2 save: the dialog, and a note that says why
  await open({ v: 2, seed: 7, diff: 'normal', t: 600 });
  check((await page.locator(`${overlay} .bh-newgame`).count()) === 1, 'an old save should fall through to the new-siege dialog');
  const old = await toastText();
  check(/older version/.test(old) && /can't be continued/.test(old), `an old save should be said to be from an older version (${old})`);
  const box = await T(() => {
    const n = document.querySelector('.bh-note');
    const r = n.getBoundingClientRect();
    const dlg = document.querySelector('.kit-overlay:not([hidden]) .bh-newgame').getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { inside: r.left >= dlg.left && r.right <= dlg.right && r.top >= dlg.top && r.bottom <= dlg.bottom, visible: !!top && (n === top || n.contains(top)) };
  });
  check(box.inside && box.visible, `the note should sit inside the dialog, readable (${JSON.stringify(box)})`);
  await shot('old-save');

  // ---- a v3 save that cannot be read (the game warns in the console, as it always has; the harness fails on any warning, so
  // this one expected warning is caught here and counted)
  await T(() => {
    const warn = console.warn.bind(console);
    window.__expectedWarns = 0;
    console.warn = (...a) => (/could not read the saved siege/.test(String(a[0])) ? window.__expectedWarns++ : warn(...a));
  });
  await open({ v: 3, seed: 7 });
  check((await T(() => window.__expectedWarns)) === 1, 'an unreadable save should still be logged to the console');
  const bad = await toastText();
  check(/couldn't be read/.test(bad), `an unreadable save should be said to be unreadable (${bad})`);

  // ---- a good save still resumes, with no note about a lost one
  await open(null);
  await page.locator(`${overlay} button`, { hasText: /^Start$/ }).click();
  await page.waitForFunction(() => window.__brinkhold && window.__brinkhold.M);
  await T(() => window.__brinkhold.save());
  await T(() => (location.hash = '/'));
  await page.waitForFunction(() => !window.__brinkhold);
  await T(() => (location.hash = '/play/brinkhold'));
  await page.waitForFunction(() => window.__brinkhold && window.__brinkhold.M);
  await sleep(300);
  const good = await toastText();
  check(/Back on the brink/.test(good) && !/saved siege/.test(good), `a good save should resume with its own note (${good})`);

  // ---- a v3 save made just before the research tree (a tier on each side, no nodes) is NOT an old save: it resumes the
  // same way, with no note, and holds the nodes its tier used to open
  const raw = await T((k) => JSON.parse(localStorage.getItem(k)), KEY);
  check(raw.v === 3 && Array.isArray(raw.sides[0].tech), 'a fresh save should carry the tree');
  for (const side of raw.sides) {
    delete side.tech;
    delete side.tprog;
    delete side.project;
    side.tier = 2;
    side.research = 300;
  }
  // Leave the running siege first: leaving saves it, which would overwrite the edited save.
  await T(() => (location.hash = '/'));
  await page.waitForFunction(() => !window.__brinkhold);
  await T(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [KEY, raw]);
  await T(() => (location.hash = '/play/brinkhold'));
  await page.waitForFunction(() => window.__brinkhold && window.__brinkhold.M);
  await sleep(300);
  const tierSave = await toastText();
  check(/Back on the brink/.test(tierSave) && !/older version|saved siege/.test(tierSave), `a tier-only v3 save should resume with no note about a lost save (${tierSave})`);
  const held = await T(() => {
    const W = window.__brinkhold;
    const F = W.M.sides[0];
    return { tech: Object.keys(F.tech), geoplant: W.B.unlocked(F, 'geoplant'), reactor: W.B.unlocked(F, 'reactor'), vault: W.B.unlocked(F, 'vault') };
  });
  check(held.geoplant && held.vault && !held.reactor, `a tier-2 save should hold the tier-2 nodes and not the tier-3 ones (${JSON.stringify(held)})`);
  check(!(await page.locator('.bh-pal[data-type="geoplant"]').evaluate((el) => el.classList.contains('is-locked'))), 'the palette should show the tier-2 room unlocked after resuming');
}, { query: '?debug' });
