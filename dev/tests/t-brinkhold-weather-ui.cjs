// Brinkhold's weather in the browser: the opening ceasefire says why it is quiet; a lull (gale, eclipse, ion storm, fog) is warned of,
// announced, shown in the top bar and the orders, hides the enemy hold under a veil that fades in and out, changes a gun's status line,
// and ends with a banner (and scrap toasts after a gale); a blimp turned back by the weather and the three boons are announced; a siege
// restored from a save with no weather shows no weather text and throws nothing. Desktop and phone layouts.
const { run, sleep } = require('./harness.cjs');

function check(ok, msg) {
  if (!ok) throw new Error(msg);
}

/** Read until `ok` holds (the page redraws on its own clock, which a loaded machine stretches), or fail with what it last saw. */
async function until(read, ok, what, ms = 8000) {
  const t0 = Date.now();
  for (;;) {
    const v = await read();
    if (ok(v)) return v;
    if (Date.now() - t0 > ms) throw new Error(`${what}: ${JSON.stringify(v)}`);
    await sleep(100);
  }
}

const SEEN = 'workgames:game:brinkhold:seenHelp';
const SAVE = 'workgames:game:brinkhold:save';
const OPEN_TEXT = {
  gale: 'A gale is howling down the chasm: no shell would fly true.',
  eclipse: 'The long eclipse: it is too dark to aim across the chasm.',
  ion: 'An ion storm has blinded every gunsight.',
  fog: 'A fog bank fills the chasm: nobody can see across.',
};
const NAME = { gale: 'Gale', eclipse: 'Eclipse', ion: 'Ion storm', fog: 'Fog' };
const SHORT = { gale: 'Gale', eclipse: 'Eclipse', ion: 'Ion', fog: 'Fog' };
const RISING = { gale: 'A gale is rising', eclipse: 'An eclipse is coming', ion: 'An ion storm is rising', fog: 'A fog bank is rolling in' };
const PASSED = { gale: 'The gale has passed', eclipse: 'The eclipse has passed', ion: 'The ion storm has passed', fog: 'The fog has lifted' };
const THE = { gale: 'the gale', eclipse: 'the eclipse', ion: 'the ion storm', fog: 'the fog' };
const EXTRA = { fog: 'Condensers make triple water while it lasts.', ion: 'Sentry guns and shields are down too.' };
const KINDS = ['gale', 'eclipse', 'ion', 'fog'];
// What a sample under each weather looks like, and the weather's own colour (game.js WX_VEIL).
const LOOKS = {
  gale: (s) => s.r > s.b + 10 && s.r < 140 && s.r > 25, // (their hold under it is a darker smudge, down to about r 30)
  eclipse: (s) => s.l < 20,
  ion: (s) => s.b > s.r + 12 && s.l < 120,
  fog: (s) => s.l > 120 && Math.abs(s.r - s.b) < 40,
};
const VEIL = { gale: { r: 74, g: 54, b: 34 }, eclipse: { r: 13, g: 14, b: 24 }, ion: { r: 6, g: 13, b: 40 }, fog: { r: 152, g: 158, b: 164 } };
// How much of the weather stays inside your own hold (game.js WX_INSIDE): the eclipse keeps the most, so nothing of yours is clear of it
const INSIDE = { gale: 0.1, eclipse: 0.2, ion: 0.08, fog: 0.14 };
const cdist = (a, b) => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
/** How far a sample has gone from its look with no weather towards the weather's colour: 0 untouched, 1 fully under it. */
const toward = (s, base, veil) => {
  const v = [veil.r - base.r, veil.g - base.g, veil.b - base.b];
  return ((s.r - base.r) * v[0] + (s.g - base.g) * v[1] + (s.b - base.b) * v[2]) / (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
};

// ---- page-side helpers, passed to evaluate
/** Orange reticle pixels (the auto-fire marks, '#ff9a6a' at 45%) in a square around world point (x, y). */
const RETICLE = ([wx, wy, half]) => {
  const W = window.__brinkhold;
  const cv = document.querySelector('.bh-canvas');
  const r = cv.getBoundingClientRect();
  const p = W.screenOf(wx, wy);
  const k = cv.width / r.width;
  const n = Math.round(half * k);
  const x0 = Math.max(0, Math.round((p.x - r.left) * k) - n);
  const y0 = Math.max(0, Math.round((p.y - r.top) * k) - n);
  const w = Math.min(cv.width, Math.round((p.x - r.left) * k) + n) - x0;
  const h = Math.min(cv.height, Math.round((p.y - r.top) * k) + n) - y0;
  if (w < 4 || h < 4) return -1;
  const sc = document.createElement('canvas');
  sc.width = w;
  sc.height = h;
  const sx = sc.getContext('2d', { willReadFrequently: true });
  sx.drawImage(cv, x0, y0, w, h, 0, 0, w, h);
  const d = sx.getImageData(0, 0, w, h).data;
  let c = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] > 90 && d[i] - d[i + 2] > 45 && d[i + 1] < d[i] - 25) c++;
  return c;
};

/** Put a rare crystal pod at world point (x, y), held still, or take it away (x null). */
const POD = ([x, y]) => {
  const W = window.__brinkhold;
  W.M.wreck = W.M.wreck.filter((q) => q.id !== 9101);
  if (x != null) W.M.wreck.push({ id: 9101, side: 0, kind: 'crystal', rare: true, x, y, vy: 0, drift: 0, phase: 0, loot: { crystal: 6 }, snag: 0, by: -1, age: 0 });
};

/**
 * Straight dark lines across the canvas: rows (and columns) where most of the picture is darker than it is a few pixels either
 * side. Under the weather nothing of theirs is drawn, so any such line is an artefact (a seam where the cloud texture repeats).
 */
const SEAMS = () => {
  const cv = document.querySelector('.bh-canvas');
  const sc = window.__wxScratch || (window.__wxScratch = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }));
  sc.width = cv.width;
  sc.height = cv.height;
  const sx = sc.getContext('2d', { willReadFrequently: true });
  sx.drawImage(cv, 0, 0);
  const W = cv.width;
  const H = cv.height;
  const d = sx.getImageData(0, 0, W, H).data;
  const L = (x, y) => (d[(y * W + x) * 4] + d[(y * W + x) * 4 + 1] + d[(y * W + x) * 4 + 2]) / 3;
  const g = Math.max(2, Math.round(W / 427)); // a few pixels at any device pixel ratio
  const rows = [];
  const cols = [];
  for (let y = g; y < H - g; y++) {
    let n = 0;
    let m = 0;
    for (let x = 0; x < W; x += 4, m++) if (L(x, y) < Math.min(L(x, y - g), L(x, y + g)) - 5) n++;
    if (n > m * 0.4) rows.push(y);
  }
  for (let x = g; x < W - g; x++) {
    let n = 0;
    let m = 0;
    for (let y = 0; y < H; y += 4, m++) if (L(x, y) < Math.min(L(x - g, y), L(x + g, y)) - 5) n++;
    if (n > m * 0.4) cols.push(x);
  }
  return { rows, cols };
};

/** Mean colour and brightness spread of a square around world point (x, y), read from the canvas itself. */
const SAMPLE = ([wx, wy, half]) => {
  const W = window.__brinkhold;
  const cv = document.querySelector('.bh-canvas');
  const r = cv.getBoundingClientRect();
  const p = W.screenOf(wx, wy);
  const k = cv.width / r.width;
  const n = Math.round(half * k);
  const cx = Math.round((p.x - r.left) * k);
  const cy = Math.round((p.y - r.top) * k);
  const x0 = Math.max(0, cx - n);
  const y0 = Math.max(0, cy - n);
  const w = Math.min(cv.width, cx + n) - x0;
  const h = Math.min(cv.height, cy + n) - y0;
  if (w < 4 || h < 4) return null;
  // read through a scratch canvas, so the game's own canvas is not read back (the browser warns about repeated readbacks of it)
  const sc = window.__wxScratch || (window.__wxScratch = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }));
  sc.width = w;
  sc.height = h;
  const sx = sc.getContext('2d', { willReadFrequently: true });
  sx.drawImage(cv, x0, y0, w, h, 0, 0, w, h);
  const d = sx.getImageData(0, 0, w, h).data;
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let s2 = 0;
  const m = d.length / 4;
  for (let i = 0; i < d.length; i += 4) {
    sr += d[i];
    sg += d[i + 1];
    sb += d[i + 2];
    const l = (d[i] + d[i + 1] + d[i + 2]) / 3;
    s2 += l * l;
  }
  const mr = sr / m;
  const mg = sg / m;
  const mb = sb / m;
  const ml = (mr + mg + mb) / 3;
  return { r: mr, g: mg, b: mb, l: ml, sd: Math.sqrt(Math.max(0, s2 / m - ml * ml)) };
};

/**
 * Where to look (world points): rock beside your dug cells (near), about 1.5, 3.5 and at least 7.5 cells from any dug cell or room (fade1, mid, far),
 * each at least two cells from any of your veins (whose soft glow spreads into the rock beside them),
 * a vein of yours and one of theirs far from any hold (vein, foeVein), the plain chasm beside their cliff (foeRef),
 * the chasm, your clifftop over the core (top), your Flak Point on the clifftop, and their lamp nearest their core.
 */
const SPOTS = (flakId) => {
  const W = window.__brinkhold;
  const B = W.B;
  const F = W.M.sides[0];
  const F1 = W.M.sides[1];
  const C = B.C;
  const GW = B.GW;
  const core = F.byId.get(F.coreId);
  const cc = core.c + core.w / 2;
  const cr = core.r + core.h / 2;
  const dug = (c, r) => {
    if (c < 0 || c >= GW || r < B.SKY || r >= B.GH) return false; // (the weather's fade counts dug rock, not the sky)
    const i = r * GW + c;
    return F.kind[i] === B.OPEN || F.kind[i] === B.RUBBLE || F.roomAt[i] > 0;
  };
  // every rock cell of yours, with how far its middle is from the nearest dug cell or room (in cells, to the edge of that cell)
  const rock = [];
  for (let r = B.SKY + 1; r < B.GH - 1; r++) {
    for (let c = 0; c < GW; c++) {
      if (F.kind[r * GW + c] !== B.STONE) continue;
      let dist = 99;
      for (let dr = -9; dr <= 9; dr++) {
        for (let dc = -9; dc <= 9; dc++) {
          if (!dug(c + dc, r + dr)) continue;
          dist = Math.min(dist, Math.hypot(Math.max(Math.abs(dc) - 0.5, 0), Math.max(Math.abs(dr) - 0.5, 0)));
        }
      }
      // a vein's glow through the weather is soft, so it spreads about a cell into the rock round it: the fade is sampled clear of that
      let byVein = false;
      for (let dr = -2; dr <= 2 && !byVein; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const cc2 = c + dc;
          const rr2 = r + dr;
          if (cc2 >= 0 && cc2 < GW && rr2 >= B.SKY && rr2 < B.GH && F.kind[rr2 * GW + cc2] === B.STONE && F.vein[rr2 * GW + cc2]) {
            byVein = true;
            break;
          }
        }
      }
      rock.push({ c, r, dist, vein: F.vein[r * GW + c], byVein, d: Math.hypot(c - cc, r - cr) });
    }
  }
  const pick = (ok) => rock.filter(ok).sort((a, b) => a.d - b.d)[0] || null;
  const near = pick((o) => o.dist < 0.6 && !o.byVein);
  const fade1 = pick((o) => Math.abs(o.dist - 1.5) < 0.3 && !o.byVein);
  const mid = pick((o) => Math.abs(o.dist - 3.5) < 0.3 && !o.byVein);
  const far = pick((o) => o.dist >= 7.5 && !o.byVein);
  const vein = pick((o) => o.dist >= 7.5 && o.vein);
  // their rock well away from their dug cells and rooms: nothing of it may show through the weather
  const dug1 = (c, r) => c >= 0 && c < GW && r >= B.SKY && r < B.GH && (F1.kind[r * GW + c] === B.OPEN || F1.kind[r * GW + c] === B.RUBBLE || F1.roomAt[r * GW + c] > 0);
  let foeRock = null;
  for (let r = B.SKY + 10; r < B.GH - 1 && !foeRock; r++) {
    for (let c = 0; c < GW && !foeRock; c++) {
      if (F1.kind[r * GW + c] !== B.STONE || F1.vein[r * GW + c]) continue;
      let any = false;
      for (let dr = -5; dr <= 5 && !any; dr++) for (let dc = -5; dc <= 5 && !any; dc++) if (dug1(c + dc, r + dr)) any = true;
      if (!any) foeRock = { c, r };
    }
  }
  let foeVein = null;
  for (let r = B.SKY + 1; r < B.GH - 1; r++) for (let c = 0; c < GW; c++) if (!foeVein && F1.kind[r * GW + c] === B.STONE && F1.vein[r * GW + c] && r > B.SKY + 8) foeVein = { c, r };
  const pt = (o) => o && { x: B.cellX(F, o.c) + C / 2, y: o.r * C + C / 2, c: o.c, r: o.r };
  const pt1 = (o) => o && { x: B.cellX(F1, o.c) + C / 2, y: o.r * C + C / 2, c: o.c, r: o.r };
  const rc0 = B.roomRect(F, core);
  const rc1 = B.roomRect(F1, F1.byId.get(F1.coreId));
  let lamp = null;
  for (const l of W.lamps(1)) {
    const d = Math.hypot(l.x - rc1.x, l.y - rc1.y);
    if (!lamp || d < lamp.d) lamp = { x: l.x, y: l.y, d };
  }
  const fl = F.byId.get(flakId);
  const rf = fl && B.roomRect(F, fl);
  return {
    near: pt(near),
    fade1: pt(fade1),
    mid: pt(mid),
    far: pt(far),
    vein: pt(vein),
    foeVein: pt1(foeVein),
    foeRock: pt1(foeRock),
    skyRef: { x: rc0.x + rc0.w / 2, y: B.GROUND_Y - 5.6 * C },
    foeRef: { x: B.WORLD_W - B.GW * C - 400, y: rc1.y + rc1.h / 2 },
    chasm: { x: B.WORLD_W / 2, y: B.GROUND_Y + 8 * C },
    top: { x: rc0.x + rc0.w / 2, y: B.GROUND_Y - 1.6 * C },
    flak: rf && { x: rf.x + rf.w / 2, y: rf.y + rf.h / 2 },
    stand: rf && { x: rf.x + 19.7, y: rf.y + 31 }, // the middle of its stand: solid metal, no sky in a sample 5 units round it
    lamp,
    mine: { x: rc0.x + rc0.w / 2, y: rc0.y + rc0.h / 2 },
    foe: { x: rc1.x + rc1.w / 2, y: rc1.y + rc1.h / 2 },
  };
};
/** The minimap's mean colour over 3 by 3 pixels at world point (x, y). */
const MINI = ([x, y]) => {
  const W = window.__brinkhold;
  const m = document.querySelector('.bh-mini');
  const k = m.width / (W.B.WORLD_W + 400);
  const px = Math.round((x + 200) * k);
  const py = Math.round(y * k + 6);
  const sc = window.__wxMini || (window.__wxMini = Object.assign(document.createElement('canvas'), { width: 3, height: 3 }));
  const t = sc.getContext('2d', { willReadFrequently: true });
  t.clearRect(0, 0, 3, 3);
  t.drawImage(m, px - 1, py - 1, 3, 3, 0, 0, 3, 3);
  const d = t.getImageData(0, 0, 3, 3).data;
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < d.length; i += 4) {
    r += d[i];
    g += d[i + 1];
    b += d[i + 2];
  }
  return { r: r / 9, g: g / 9, b: b / 9 };
};

async function suite(page, shot, phone) {
  const T = (fn, arg) => page.evaluate(fn, arg);
  const overlay = '.kit-overlay:not([hidden])';
  const click = phone ? (l) => l.tap() : (l) => l.click();
  const tag = phone ? 'phone-' : '';
  const toasts = () => page.locator('.kit-toast').allInnerTexts();
  const banner = () =>
    T(() => {
      const b = document.querySelector('.bh-banner');
      return b.hidden ? '' : b.textContent;
    });
  /** Escape would open the menu when nothing is open, so close an overlay only if there is one. */
  const closeMenu = () =>
    T(() => {
      const o = document.querySelector('.kit-overlay:not([hidden])');
      const b = o && [...o.querySelectorAll('button')].find((x) => /^(Resume|Dig in|Back to the siege|Back)$/.test(x.textContent.trim()));
      if (b) b.click();
    });
  const barBox = () =>
    T(() => {
      const r = document.querySelector('.bh-top').getBoundingClientRect();
      const t = document.querySelector('.bh-top');
      return { l: r.left, r: r.right, vw: window.innerWidth, over: t.scrollWidth - t.clientWidth };
    });
  const barFits = async () => {
    const b = await barBox();
    return b.l >= 0 && b.r <= b.vw && b.over <= 1;
  };
  const advice = () => page.locator('.bh-advice li').allInnerTexts();
  const topBar = () =>
    T(() => ({ label: document.querySelector('.bh-war__label').textContent, time: document.querySelector('.bh-war__time').textContent }));
  /** Look at a hold's core (side 0 yours, 1 theirs) and sample the middle of it. */
  const core = async (side, half = 14) => {
    const at = await T((side) => {
      const W = window.__brinkhold;
      const F = W.M.sides[side];
      const rc = W.B.roomRect(F, F.byId.get(F.coreId));
      const x = rc.x + rc.w / 2;
      const y = rc.y + rc.h / 2;
      W.look(x, y, 1.2);
      return { x, y };
    }, side);
    await sleep(250); // a frame or two, so the canvas shows what the camera now looks at
    return () => T(SAMPLE, [at.x, at.y, half]);
  };

  // every toast that appears, in order: a later toast replaces an earlier one, and a test must not depend on the race
  await T(() => {
    window.__toastLog = [];
    new MutationObserver((ms) => {
      for (const m of ms) for (const n of m.addedNodes) if (n.classList && n.classList.contains('kit-toast')) window.__toastLog.push(n.textContent);
    }).observe(document.body, { childList: true, subtree: true });
  });

  // ---- a new siege: weather on, an opening cause, announced in the toast, the orders and the top bar; their hold is hidden
  await T(([a, b]) => {
    localStorage.setItem(a, 'true'); // no first-run help, so the opening toast shows
    localStorage.removeItem(b);
  }, [SEEN, SAVE]);
  await T(() => (location.hash = '/play/brinkhold'));
  await page.waitForSelector(`${overlay} .bh-newgame`);
  await page.locator(`${overlay} input[aria-label="Wall seed"]`).fill('7');
  await click(page.locator(`${overlay} button`, { hasText: /^Start$/ }));
  await page.waitForSelector('.bh-canvas');
  await T(() => window.__brinkhold.setPaused(true));
  const open = await T(() => {
    const M = window.__brinkhold.M;
    return M.wx ? { open: M.wx.open, phase: M.wx.phase, kinds: window.__brinkhold.B.WX.KINDS, ceasefire: M.ceasefire } : null;
  });
  check(open && KINDS.includes(open.open), `a new siege should have weather with an opening cause (${JSON.stringify(open)})`);
  check(open.phase === '' && open.ceasefire > 0, `and no lull yet, with the ceasefire running (${JSON.stringify(open)})`);
  const t0 = await toasts();
  check(t0.some((t) => t.startsWith(OPEN_TEXT[open.open]) && /Ceasefire for \d+:\d\d\. Build up before the guns open\.$/.test(t)), `the opening toast should name the cause: ${JSON.stringify(t0)}`);
  await closeMenu();
  const adv0 = await until(advice, (a) => a.includes(OPEN_TEXT[open.open]), 'the orders should name the opening cause');
  check(adv0.some((t) => /^Ceasefire: \d+:\d\d left\. Get guns on the cliff face before it ends\.$/.test(t)), `and keep the build-up line: ${JSON.stringify(adv0)}`);
  const bar0 = await topBar();
  check(bar0.label === SHORT[open.open], `the top bar should name the weather in the opening: ${JSON.stringify(bar0)}`);
  check(await barFits(), `the top bar should fit the screen: ${JSON.stringify(await barBox())}`);
  for (const k of KINDS) {
    // whichever it is, the label fits the bar (an 'Eclipse' is the longest)
    await T((k) => {
      window.__brinkhold.M.wx.open = k;
      window.__brinkhold.fast(0);
    }, k);
    check((await topBar()).label === SHORT[k] && (await barFits()), `opening ${k}: the label should fit the top bar: ${JSON.stringify([await topBar(), await barBox()])}`);
  }
  await T((k) => {
    window.__brinkhold.M.wx.open = k;
    window.__brinkhold.fast(0);
  }, open.open);
  const foe = await core(1);
  const hidden0 = await until(foe, (s) => s && s.sd < 5, 'their core should be hidden in the opening ceasefire'); // a moment clear of the weather's own streaks
  // the whole world is under it, the chasm too, not only their hold
  const chasm0 = await T(() => {
    const W = window.__brinkhold;
    const p = { x: W.B.WORLD_W / 2, y: W.B.GROUND_Y + 8 * W.B.C };
    W.look(p.x, p.y, 1.2);
    return p;
  });
  await sleep(250);
  await until(() => T(SAMPLE, [chasm0.x, chasm0.y, 14]), (s) => s && LOOKS[open.open](s), `the chasm should be under the ${open.open} in the opening`);
  // a rare pod rising in the chasm shows above the opening's weather: the grapples can still go for it, and a toast says it is there
  const podSeen = async () => {
    const p = await T(() => window.__brinkhold.M.wreck.find((q) => q.id === 9101));
    return p && T(SAMPLE, [p.x, p.y, 12]);
  };
  await T(() => {
    // a moment between lightning flashes, which would light the spot up whatever is drawn there
    const W = window.__brinkhold;
    let t = 100;
    while (W.wxFlash(t) > 0) t += 0.01;
    W.wxClock = t;
  });
  await T(POD, [chasm0.x - 120, chasm0.y]);
  await sleep(200);
  // a pod in plain view reads a spread of 40 to 80; under the weather, under 3
  const podS = await podSeen();
  check(podS && podS.sd > 25 && cdist(podS, VEIL[open.open]) > 60, `a rare pod should show above the ${open.open} in the opening: ${JSON.stringify(podS)}`);
  await T(() => {
    window.__brinkhold.wxClock = null;
  });
  await T(POD, [null]);
  await core(1); // look back at their core
  await shot(`${tag}opening`);
  // Take the ceasefire away: the veil fades out over about two seconds and their hold shows.
  await T(() => {
    window.__brinkhold.M.ceasefire = 0.05;
    window.__brinkhold.fast(0.2);
  });
  check((await banner()) === 'The ceasefire is over', `the end of the ceasefire should be announced (${await banner()})`);
  const base = await until(foe, (s) => s && s.sd > 14, 'their core should show once the ceasefire is over');
  check(hidden0.sd < base.sd * 0.4, `hidden: spread ${hidden0.sd.toFixed(1)} against ${base.sd.toFixed(1)} in the open`);
  const mine = await core(0);
  const mineBase = await until(mine, (s) => s && s.sd > 8, 'your own core should be visible');
  check((await topBar()).label === 'War', `after the ceasefire the bar says War (${JSON.stringify(await topBar())})`);

  // ---- a stocked hold with a gun, a barracks and soldiers (as the blimp test does it)
  const rig = await T(() => {
    const W = window.__brinkhold;
    W.start({ seed: 7, diff: 'normal' });
    const B = W.B;
    const M = W.M;
    M.ceasefire = 0;
    const F = M.sides[0];
    const idx = (c, r) => r * B.GW + c;
    B.grantTech(F, 'all');
    const core = F.byId.get(F.coreId);
    core.inv = { water: 40, food: 60, ore: 0, alloy: 260, shells: 30, missiles: 0, crystal: 0 }; // well short of the core's store, so dew rain has room
    while (F.crew.length < 16) B.addCrew(F, core.c, core.r + 1);
    const g = F.gal0;
    for (let r = g; r <= g + 1; r++) for (let c = 0; c <= F.shaft - 1; c++) F.kind[idx(c, r)] = B.OPEN;
    for (const c of [3, 8]) for (let r = g; r <= g + 1; r++) {
      F.fix[idx(c, r)] = B.BEAM;
      F.fixHp[idx(c, r)] = B.FIX.beam.hp;
    }
    F.ver++;
    F.structDirty = true;
    F.walkDirty = true;
    W.fast(3);
    const bar = B.addRoom(F, 'barracks', 0, g);
    W.fast(3);
    for (const cr of F.crew.slice(0, 4)) {
      cr.sol = 1;
      cr.hp = B.SOLDIER_HP;
    }
    W.fast(10);
    // a gun on the cliff face, found the way the other tests do
    let gun = null;
    for (let d = 2; d < 30 && !gun; d++) {
      for (let dr = -4; dr <= 8 && !gun; dr++) {
        for (const dc of [d, -d]) {
          const c = core.c + dc;
          const r = core.r + dr;
          if (B.checkPlace(F, 'autocannon', c, r, { dig: true }).ok) {
            F.kind[B.idx(c, r)] = B.OPEN;
            F.rockHp[B.idx(c, r)] = 0;
            F.ver++;
            F.structDirty = true;
            F.walkDirty = true;
            gun = B.addRoom(F, 'autocannon', c, r);
            gun.build = 0;
            gun.built = true;
            break;
          }
        }
      }
    }
    // a Flak Point on the clifftop, nearest the shaft, built
    let spot = null;
    for (let c = 0; c < B.GW; c++) if (B.checkPlace(F, 'flak', c, B.SKY - 1).ok && (spot == null || Math.abs(c - F.shaft) < Math.abs(spot - F.shaft))) spot = c;
    const flak = spot == null ? null : B.addRoom(F, 'flak', spot, B.SKY - 1);
    if (flak) {
      flak.build = 0;
      flak.built = true;
    }
    W.fast(5);
    W.setPaused(true);
    return { gun: gun ? gun.id : 0, flak: flak ? flak.id : 0 };
  });
  check(rig.gun, 'setup: a gun should have found a place');
  check(rig.flak, 'setup: a Flak Point should fit on your clifftop');
  await T(() => window.__brinkhold.setPaused(true));
  const foe1 = await core(1);
  const foeBase = await until(foe1, (s) => s && s.sd > 14, 'setup: their core should show with no weather');
  const mine1 = await core(0);
  const mineB = await until(mine1, (s) => s && s.sd > 8, 'setup: yours should show');
  // the spots the weather is judged at, with no weather
  const SP = await T(SPOTS, rig.flak);
  check(SP.near && SP.fade1 && SP.mid && SP.far && SP.vein && SP.foeVein && SP.foeRock && SP.flak, `setup: spots to sample: ${JSON.stringify(SP)}`);
  const spot = (p, half = 14) => async () => {
    await T(([x, y]) => window.__brinkhold.look(x, y, 1.2), [p.x, p.y]);
    await sleep(200);
    return T(SAMPLE, [p.x, p.y, half]);
  };
  const baseOf = {};
  for (const k of ['near', 'fade1', 'mid', 'far', 'vein', 'foeVein', 'foeRock', 'chasm', 'top', 'flak', 'skyRef', 'foeRef']) baseOf[k] = await until(spot(SP[k]), (s) => !!s, `setup: ${k} in view`);
  baseOf.stand = await until(spot(SP.stand, 5), (s) => !!s, 'setup: the stand of your Flak Point in view');
  check(!LOOKS.fog(baseOf.chasm) && cdist(baseOf.chasm, VEIL.gale) > 20, `setup: the chasm is plain with no weather: ${JSON.stringify(baseOf.chasm)}`);
  const miniB = phone ? null : { chasm: await T(MINI, [SP.chasm.x, SP.chasm.y]), mine: await T(MINI, [SP.mine.x, SP.mine.y]) };

  // The auto-fire reticle on their room: drawn while the guns may fire, not while they are held (it would show where their rooms are)
  const aimAt = () =>
    T(() => {
      const W = window.__brinkhold;
      const F0 = W.M.sides[0];
      const F1 = W.M.sides[1];
      const B = W.B;
      // the carved gun has no crew, so the sim never picks its mark: name one (their core), as the sim would
      if (!F1.byId.get(F0.autoTgt) && F0.autoCell < 0) {
        F0.autoTgt = F1.coreId;
        F0.autoT = W.M.time + 1e6;
      }
      let x;
      let y;
      let half;
      if (F0.autoCell >= 0) {
        // breaching the rock over their buried core
        x = B.cellX(F1, F0.autoCell % B.GW) + B.C / 2;
        y = Math.floor(F0.autoCell / B.GW) * B.C + B.C / 2;
        half = B.C * 1.2;
      } else {
        const room = F1.byId.get(F0.autoTgt);
        if (!room) return { none: JSON.stringify([F0.autoTgt, F0.autoCell, F0.rooms.filter((r) => r.type === 'autocannon').map((r) => [r.status, r.staff, r.cut])]) };
        const rc = B.roomRect(F1, room);
        x = rc.x + rc.w / 2;
        y = rc.y + rc.h / 2;
        half = Math.max(rc.w, rc.h) * 0.9 * 1.2;
      }
      W.look(x, y, 1.2);
      return { x, y, half };
    });
  const aim = await aimAt();
  check(aim && !aim.none, `setup: the guns should have an auto target ${aim && aim.none}`);
  await sleep(300);
  const reticleOpen = await until(() => T(RETICLE, [aim.x, aim.y, aim.half]), (n) => n > 15, 'setup: the auto-fire reticle should show on their room while the guns may fire');

  // ---- each kind of lull
  const looks = LOOKS;
  for (const kind of KINDS) {
    const clear = async () => {
      // end whatever runs, let the veil go and the toasts and banner clear
      await T(() => {
        const W = window.__brinkhold;
        const w = W.M.wx;
        if (w.phase) {
          w.start = Math.min(w.start, W.M.time);
          w.end = W.M.time;
          W.fast(0.2);
        }
        W.M.events.length = 0;
      });
      await sleep(3300);
    };
    await T(([kind]) => {
      window.__toastLog = [];
      const W = window.__brinkhold;
      W.B.startLull(W.M, kind, 120, 20);
      W.fast(1);
    }, [kind]);
    check((await banner()) === `${RISING[kind]}: the guns fall silent in 20 s`, `${kind}: the warning banner: ${JSON.stringify(await banner())}`);
    check(await T(() => document.querySelector('.bh-banner').dataset.kind === 'warn'), `${kind}: a warning is amber`);
    const warnBar = await topBar();
    check(await barFits(), `${kind}: the bar fits while warning: ${JSON.stringify(await barBox())}`);
    check(warnBar.label === `${SHORT[kind]} in` && /^0:(19|18)$/.test(warnBar.time), `${kind}: the bar counts down the warning: ${JSON.stringify(warnBar)}`);
    const wadv = await until(advice, (a) => a.some((t) => t.startsWith(`${RISING[kind]}: the guns fall silent in`)), `${kind}: the orders should warn`);
    check(wadv.some((t) => /Blimps turn home\.$/.test(t)), `${kind}: and say blimps turn home`);
    // part way through the warning the veil is part way in
    await T(() => window.__brinkhold.fast(10));
    await core(1);
    await sleep(500);
    const farFromBase = (s) => s && Math.hypot(s.r - foeBase.r, s.g - foeBase.g, s.b - foeBase.b) > 5;
    const part = await until(foe1, farFromBase, `${kind}: part way through the warning their hold should be partly under the veil`);
    const dist = Math.hypot(part.r - foeBase.r, part.g - foeBase.g, part.b - foeBase.b);
    check(part && dist > 5, `${kind}: part way through the warning their hold is partly under the veil (colour moved ${dist} from ${JSON.stringify(foeBase)} to ${JSON.stringify(part)})`);

    await T(() => window.__brinkhold.fast(10.5));
    const on = await banner();
    check(new RegExp(`^${NAME[kind]}: the guns are silent for [12]:\\d\\d\\. Repairs cost no alloy\\.$`).test(on), `${kind}: the lull banner: ${JSON.stringify(on)}`);
    if (EXTRA[kind]) check((await toasts()).includes(EXTRA[kind]), `${kind}: its extra effect should be a toast: ${JSON.stringify(await toasts())}`);
    const bar = await topBar();
    check(bar.label === SHORT[kind] && /^[01]:\d\d$/.test(bar.time), `${kind}: the bar shows the lull and the time left: ${JSON.stringify(bar)}`);
    check(await T(() => !document.querySelector('.bh-top').classList.contains('is-war')), `${kind}: the bar is not in war colours`);
    if (phone) {
      const fit = await T(() => {
        const b = document.querySelector('.bh-banner').getBoundingClientRect();
        return { l: b.left, r: b.right, vw: window.innerWidth };
      });
      check(fit.l >= 0 && fit.r <= fit.vw, `${kind}: the banner fits the phone: ${JSON.stringify(fit)}`);
      check(await barFits(), `${kind}: the top bar fits the phone: ${JSON.stringify(await barBox())}`);
    }
    // the veil: their core is hidden, in the colour of the weather; yours is as before
    await core(1);
    const hid = await until(foe1, (s) => s && s.sd < 8 && looks[kind](s), `${kind}: their core should be under a ${kind} veil`);
    check(hid.sd < foeBase.sd * 0.4, `${kind}: their hold should be hidden (spread ${hid.sd.toFixed(1)} against ${foeBase.sd.toFixed(1)})`);
    if (kind === 'ion') await T(() => {
      // a moment between flashes, so their hold is dark while it is judged
      const W = window.__brinkhold;
      let t = 100;
      while (W.wxFlash(t) > 0) t += 0.01;
      W.wxClock = t;
    });
    await core(0);
    const my = await until(mine1, (s) => !!s, `${kind}: your core in view`);
    if (kind === 'eclipse') check(my.l > mineB.l * 0.2 && my.l < mineB.l * 1.2 && my.sd > mineB.sd * 0.2, `eclipse: your hold should still be readable (${JSON.stringify(my)} against ${JSON.stringify(mineB)})`);
    else check(my.sd > mineB.sd * 0.5 && my.l > mineB.l * 0.6 && my.l < mineB.l * 1.5, `${kind}: your own core should look as before (${JSON.stringify(my)} against ${JSON.stringify(mineB)})`);
    // the whole world is under it but your hold: the chasm and rock far from your hold in its colour, rock beside your dug cells only partly
    const ch = await until(spot(SP.chasm), (s) => s && looks[kind](s), `${kind}: the chasm should be under the weather`);
    const far = await until(spot(SP.far), (s) => s && looks[kind](s), `${kind}: rock far from your hold should be under the weather`);
    // in a lull the grapples are reeled in, and wreckage is under the weather with the rest
    await T(([x, y]) => window.__brinkhold.look(x, y, 1.2), [SP.chasm.x, SP.chasm.y]);
    await T(POD, [SP.chasm.x - 120, SP.chasm.y]);
    await until(podSeen, (s) => s && looks[kind](s) && s.sd < 14, `${kind}: wreckage should be under the weather in a lull`);
    await T(POD, [null]);
    if (kind === 'fog') {
      // mark the far rock to dig, then plan a Bunkhouse out there: the weather lifts off both, so you can see what you have planned
      await T((p) => {
        const W = window.__brinkhold;
        W.B.setMark(W.M.sides[0], p.c, p.r, true);
      }, SP.far);
      await until(spot(SP.far), (s) => s && !looks.fog(s), 'fog: a cell you mark to dig should come out from under the weather');
      await T((p) => {
        const W = window.__brinkhold;
        W.B.setMark(W.M.sides[0], p.c, p.r, false);
      }, SP.far);
      await until(spot(SP.far), (s) => s && looks.fog(s), 'fog: unmarked, it goes back under');
      const bp = await T((p) => {
        const W = window.__brinkhold;
        const B = W.B;
        const F = W.M.sides[0];
        for (let d = 0; d < 4; d++) {
          for (const [dc, dr] of [[0, 0], [-d, 0], [d, 0], [0, d], [0, -d], [-d, d], [d, d]]) {
            const r = B.placePlan(W.M, F, 'quarters', p.c + dc, p.r + dr);
            if (r.ok) {
              const pl = F.plans[F.plans.length - 1];
              const rc = { x: B.cellX(F, pl.c) + B.ROOMS.quarters.w * B.C / 2, y: (pl.r + B.ROOMS.quarters.h / 2) * B.C };
              return { id: pl.id, ...rc };
            }
          }
        }
        return null;
      }, SP.far);
      check(bp, 'fog: setup: a Bunkhouse blueprint should fit out in the rock');
      await until(spot(bp), (s) => s && !looks.fog(s), 'fog: a blueprint should come out from under the weather');
      await T((id) => {
        const W = window.__brinkhold;
        const F = W.M.sides[0];
        const pl = F.plans.find((q) => q.id === id);
        if (pl) W.B.cancelPlan(F, pl);
      }, bp.id);
      // dig the far rock out: the weather lifts off it as your hold grows
      await T((p) => {
        const W = window.__brinkhold;
        const F = W.M.sides[0];
        const i = p.r * W.B.GW + p.c;
        window.__dug = { i, kind: F.kind[i], hp: F.rockHp[i] };
        F.kind[i] = W.B.OPEN;
        F.rockHp[i] = 0;
        F.ver++;
        F.structDirty = true;
        F.walkDirty = true;
      }, SP.far);
      await until(spot(SP.far), (s) => s && !looks.fog(s) && s.l < 100, 'fog: a cell you dig should come out from under the weather');
      await T(() => {
        const W = window.__brinkhold;
        const F = W.M.sides[0];
        const d = window.__dug;
        F.kind[d.i] = d.kind;
        F.rockHp[d.i] = d.hp;
        F.ver++;
        F.structDirty = true;
        F.walkDirty = true;
      });
      await until(spot(SP.far), (s) => s && looks.fog(s), 'fog: filled in again, it goes back under');
    }
    // the soft fade: rock beside your hold is clear, about 1.5 cells out nearly clear, 3.5 cells out partly covered, 7.5 and more fully
    // under the weather (measured against the plain weather colour, with the clouds and wisps off; coverage is how far a sample has gone from its look
    // with no weather towards that colour)
    await T(() => {
      window.__brinkhold.wxNoClouds = true;
    });
    const cover = async (k) => {
      const v = [];
      for (let n = 0; n < 3; n++) {
        const s = await until(spot(SP[k]), (q) => !!q, `${kind}: ${k} in view`);
        v.push(toward(s, baseOf[k], VEIL[kind]));
        await sleep(150);
      }
      return v.sort((p, q) => p - q)[1];
    };
    const cNear = await cover('near');
    const c1 = await cover('fade1');
    const cMid = await cover('mid');
    const cFar = await cover('far');
    const fadeMsg = `near ${cNear.toFixed(2)}, 1.5 cells ${c1.toFixed(2)}, 3.5 cells ${cMid.toFixed(2)}, 7.5+ cells ${cFar.toFixed(2)}`;
    check(cNear < INSIDE[kind] + 0.2 && c1 < INSIDE[kind] + 0.3, `${kind}: rock beside your hold and 1.5 cells out should be nearly clear (${fadeMsg})`);
    check(cMid > INSIDE[kind] + 0.25 && cMid < 0.85, `${kind}: rock 3.5 cells out should be partly covered (${fadeMsg})`);
    check(cFar > 0.88, `${kind}: rock 7.5 cells and more out should be fully under the weather (${fadeMsg})`);
    check(cNear <= c1 + 0.05 && c1 < cMid - 0.1 && cMid < cFar - 0.1, `${kind}: the fade should only thicken with distance (${fadeMsg})`);
    // your own veins show through it wherever they are; theirs do not
    const vS = await until(spot(SP.vein), (s) => !!s, `${kind}: your far vein in view`);
    const vBaseGap = cdist(baseOf.vein, VEIL[kind]);
    const vGap = cdist(vS, VEIL[kind]);
    check(vGap > Math.max(14, vBaseGap * 0.5), `${kind}: your vein far from your hold should show through (${vGap.toFixed(0)} from the weather's colour; ${vBaseGap.toFixed(0)} with no weather; ${JSON.stringify(vS)})`);
    // (with the clouds off, and the gale's streaks with them, the weather is its plain colour, so even a few per cent of their real rock or vein showing is measurable;
    // an ion storm's flash is the one thing that lets it, and its bolts always colour the dust, so it gets a looser bound)
    await until(spot(SP.foeVein), (s) => s && cdist(s, VEIL[kind]) < (kind === 'ion' ? 9 : 5) && s.sd < (kind === 'ion' ? 9 : 3), `${kind}: their veins must stay hidden`);
    await until(spot(SP.foeRock), (s) => s && cdist(s, VEIL[kind]) < (kind === 'ion' ? 9 : 2.5) && s.sd < (kind === 'ion' ? 9 : 3), `${kind}: their rock must stay hidden, with none of it showing through`);
    const near = await until(spot(SP.near), (s) => !!s, `${kind}: rock beside your hold in view`);
    const dN = cdist(near, baseOf.near);
    const dF = cdist(far, baseOf.far);
    check(dN < dF * 0.7, `${kind}: rock beside your dug cells should be only partly under it, a soft edge (moved ${dN.toFixed(1)} against ${dF.toFixed(1)} far off)`);
    // the open air over your clifftop is under the weather like the rest of the sky (no pale patch where the veil thins), and your Flak Point up there shows through it.
    // How far under it the gun is, is measured on its stand alone: the sky behind the rest of it changes far more than the gun does.
    const top = await until(spot(SP.top), (s) => !!s, `${kind}: your clifftop in view`);
    const fTop = toward(top, baseOf.top, VEIL[kind]);
    check(fTop > 0.93, `${kind}: no bright sky should show over your clifftop (${fTop.toFixed(2)} of the way under it)`);
    await T(() => window.__brinkhold.clearFx()); // a shell bursting on it as the game paused would count as contrast
    await sleep(200);
    const fl = await until(spot(SP.flak), (s) => !!s, `${kind}: your Flak Point in view`);
    const stand = await until(spot(SP.stand, 5), (s) => !!s, `${kind}: its stand in view`);
    const under = toward(stand, baseOf.stand, VEIL[kind]);
    console.log(`[weather] ${kind}: the Flak Point is ${(under * 100).toFixed(0)}% under it (contrast ${fl.sd.toFixed(1)})`);
    check(fl.sd > 9 && under > 0.05 && under < 0.6, `${kind}: your Flak Point on the clifftop should show through, but not clearly (${(under * 100).toFixed(0)}% under the weather, contrast ${fl.sd.toFixed(1)}; ${JSON.stringify(stand)} against ${JSON.stringify(baseOf.stand)})`);
    await T(() => {
      window.__brinkhold.wxNoClouds = false;
    });
    // what shows of their hold: dark shapes through a gale; nothing through fog, an eclipse (but their lamps) or an ion storm between flashes
    const foeNow = await core(1);
    if (kind === 'gale') {
      // only a dark smudge of their hold: no detail through the dust at any moment (sampled over a couple of seconds as the gusts
      // go by), and darker than the open chasm beside their cliff, which is where the smudge is
      for (let n = 0; n < 8; n++) {
        const g = await until(foeNow, (s) => !!s, 'gale: their core in view');
        check(g.sd < 6 && g.r > g.b + 10, `gale: their hold should show no detail, only a dark shape (${JSON.stringify(g)})`);
        await sleep(250);
      }
      // (the clouds off, so the dust beside it is the plain colour to compare with)
      await T(() => {
        window.__brinkhold.wxNoClouds = true;
      });
      await sleep(200);
      const g = await until(foeNow, (s) => !!s, 'gale: their core in view');
      const ref = await until(spot(SP.foeRef), (s) => !!s, 'gale: the chasm beside their cliff in view');
      await core(1);
      await T(() => {
        window.__brinkhold.wxNoClouds = false;
      });
      check(g.l < ref.l - 10, `gale: their hold should be a darker shape than the dust beside it (${g.l.toFixed(1)} against ${ref.l.toFixed(1)})`);
      check(g.b - g.r - (ref.b - ref.r) < 26, `gale: their core's colour should not come through (${JSON.stringify(g)} against ${JSON.stringify(ref)})`);
    } else await until(foeNow, (s) => s && s.sd < 8 && looks[kind](s), `${kind}: nothing of their hold should show`);
    if (kind === 'eclipse' && SP.lamp) await until(spot(SP.lamp, 6), (s) => s && s.sd > 15 && s.l > 20, 'eclipse: their lamps should show as points of light');
    if (kind === 'fog' && SP.lamp) await until(spot(SP.lamp, 6), (s) => s && s.sd < 6 && looks.fog(s), 'fog: not even their lamps show');
    if (kind === 'ion') {
      await T(() => {
        const W = window.__brinkhold;
        let t = 100;
        while (W.wxFlash(t) < 1) t += 0.01;
        W.wxClock = t;
      });
      const flash = await until(await core(1), (s) => s && s.sd > 12 && cdist(s, VEIL.ion) > 20, 'ion: a lightning flash should light up their hold');
      check(flash.sd > 12, 'flash');
    }
    // the minimap matches: the weather over it all, your hold showing through it, theirs as much as the kind allows
    if (!phone) {
      const mc = await T(MINI, [SP.chasm.x, SP.chasm.y]);
      // (with no weather the minimap's chasm is already nearly the eclipse's black)
      check(cdist(mc, VEIL[kind]) < 12 && (kind === 'eclipse' || cdist(miniB.chasm, VEIL[kind]) > 20), `${kind}: the minimap's chasm should be under the weather (${JSON.stringify(mc)}, ${JSON.stringify(miniB.chasm)} before)`);
      const mm = await T(MINI, [SP.mine.x, SP.mine.y]);
      check(mm.b > mm.r + 40 && cdist(mm, VEIL[kind]) > 60, `${kind}: your core should show on the minimap (${JSON.stringify(mm)})`);
      const mf = await T(MINI, [SP.foe.x, SP.foe.y]);
      if (kind === 'ion') check(mf.b > mf.r + 40 && cdist(mf, VEIL.ion) > 40, `ion: their core should flash on the minimap (${JSON.stringify(mf)})`);
      else if (kind === 'gale') check(cdist(mf, VEIL.gale) > 8 && (mf.r + mf.g + mf.b) / 3 < (VEIL.gale.r + VEIL.gale.g + VEIL.gale.b) / 3 - 6 && mf.b < mf.r + 3, `gale: their core should show only as a dark shape on the minimap, not its colour (${JSON.stringify(mf)})`);
      else check(cdist(mf, VEIL[kind]) < 12, `${kind}: their core should not show on the minimap (${JSON.stringify(mf)})`);
    }
    await T(() => {
      window.__brinkhold.wxClock = null;
    });
    if (!phone) {
      await T(() => window.__brinkhold.look(3420, 760, 0.62));
      await sleep(500);
      await shot(`${kind}`);
      await T(([x, y]) => window.__brinkhold.look(x, y + 120, 0.8), [SP.mine.x, SP.mine.y]); // your own hold under it
      await sleep(500);
      await shot(`${kind}-yours`);
      await T(([x, y]) => window.__brinkhold.look(x + 250, y + 120, 0.8), [SP.foe.x, SP.foe.y]); // their hold under it
      await sleep(500);
      await shot(`${kind}-theirs`);
      // the clouds drift with no seams: a line where their texture repeats would cross the whole of their side
      const seams = await T(SEAMS);
      check(!seams.rows.length && !seams.cols.length, `${kind}: the weather over their hold should have no straight seams (${JSON.stringify(seams)})`);
    }
    if (kind === 'eclipse') {
      const a2 = await aimAt();
      check(a2 && !a2.none, 'the guns should still have an auto target');
      await sleep(300);
      const marks = await until(() => T(RETICLE, [a2.x, a2.y, a2.half]), (n) => n >= 0 && n < reticleOpen * 0.2, `eclipse: the auto-fire reticle should not show over their hidden hold (open: ${reticleOpen})`);
      check(marks < reticleOpen * 0.2, 'no reticle');
    }
    // the orders
    await closeMenu();
    const adv = await until(advice, (a) => a.some((t) => t.startsWith(`${NAME[kind]}: guns silent for`)), `${kind}: the orders should say the guns are silent`);
    check(adv.some((t) => new RegExp(`^${NAME[kind]}: guns silent for [12]:\\d\\d\\. Repairs cost no alloy now\\.$`).test(t)), `${kind}: and that repairs are free: ${JSON.stringify(adv)}`);
    check(adv.includes('Gun crews have gone to other work until it clears.'), `${kind}: and that gun crews have gone: ${JSON.stringify(adv)}`);
    if (EXTRA[kind]) check(adv.includes(EXTRA[kind]), `${kind}: and its extra effect: ${JSON.stringify(adv)}`);
    // the gun's status line
    const st = await T((id) => {
      const W = window.__brinkhold;
      const F = W.M.sides[0];
      const room = F.byId.get(id);
      W.look(W.B.roomRect(F, room).x, W.B.roomRect(F, room).y + 110, 1.2); // the gun in the upper part of the view: on a phone the panel covers the lower part
      const p = W.cellScreen(0, room.c, room.r);
      room.cut = false; // the carved gun has no walkway to it; this line is about the weather, not walkways
      return { x: p.x, y: p.y, status: room.status };
    }, rig.gun);
    check(st.status === 'ceasefire', `${kind}: the gun should be holding fire (${st.status})`);
    await sleep(300);
    if (phone) await page.touchscreen.tap(st.x, st.y);
    else await page.mouse.click(st.x, st.y);
    await sleep(300);
    if (process.env.WXDBG) console.log(JSON.stringify(st), await T(([x, y]) => { const e = document.elementFromPoint(x, y); return { w: innerWidth, h: innerHeight, el: e && e.className + ' ' + e.tagName, sel: window.__brinkhold.selected }; }, [st.x, st.y]));
    await sleep(300);
    const line = await until(() => page.locator('.bh-state').allInnerTexts(), (a) => a.some((t) => /holding fire/.test(t)), `${kind}: the gun's status line`);
    check(line.some((t) => t.startsWith(`Ready, holding fire for ${THE[kind]}`)), `${kind}: it should hold fire for the weather: ${JSON.stringify(line)}`);
    check(!line.some((t) => /for the ceasefire/.test(t)), `${kind}: and not for the ceasefire`);
    await page.keyboard.press('Escape'); // deselect the gun (or, if it was not selected, open the menu: close that)
    await sleep(200);
    await closeMenu();

    // the touch it leaves inside your hold, against the same moment with the weather faded out (the sim stays paused, so no crew move)
    await core(0);
    // (a wisp drifting across the core dulls it for a moment, so take the middle of seven moments well apart)
    const moments = [];
    for (let n = 0; n < 7; n++) {
      await T((t) => {
        window.__brinkhold.wxClock = t;
      }, 20 + n * 37.3);
      await sleep(120);
      moments.push(await until(mine1, (s) => !!s, `${kind}: your core in view`));
    }
    await T(() => {
      window.__brinkhold.wxClock = null;
    });
    const inOn = moments.sort((p, q) => p.sd - q.sd)[3];
    console.log(`[weather] ${kind}: your core keeps a spread of ${moments.map((m) => m.sd.toFixed(0)).join(', ')}`);
    const held = await T(() => {
      const w = window.__brinkhold.M.wx;
      const h = { phase: w.phase };
      w.phase = '';
      return h;
    });
    await sleep(2600); // the weather fades out over 2 s
    const off = await until(mine1, (s) => !!s, `${kind}: your core with the weather faded`);
    await T((h) => {
      window.__brinkhold.M.wx.phase = h.phase;
    }, held);
    await sleep(200);
    const rl = inOn.l / off.l;
    if (kind === 'eclipse') check(rl < 0.95 && rl > 0.5, `eclipse: your hold should be dimmer under it but readable (${rl.toFixed(2)} of its brightness)`);
    else check(rl > 0.8 && rl < 1.25 && inOn.sd > off.sd * 0.7, `${kind}: your hold should be nearly as clear as with no weather (${rl.toFixed(2)} of its brightness, spread ${inOn.sd.toFixed(1)} against ${off.sd.toFixed(1)})`);
    // it ends: the banner, the veil goes, a gale blows scrap in
    await T(() => {
      const W = window.__brinkhold;
      W.M.events.length = 0;
      W.M.wreck.length = 0;
      W.fast(130);
    });
    const over = await banner();
    check(over === `${PASSED[kind]}: the guns open again`, `${kind}: the end banner: ${JSON.stringify(over)}`);
    const scrap = (await T(() => window.__toastLog)).some((t) => /scrap onto the clifftops/.test(t));
    check(scrap === (kind === 'gale'), `${kind}: scrap toast only after a gale: ${JSON.stringify(await toasts())}`);
    if (kind === 'gale') check((await T(() => window.__brinkhold.M.wreck.length)) > 0, 'the gale should have blown scrap in');
    check((await topBar()).label === 'War', `${kind}: the bar goes back to War`);
    await core(1);
    const back = await until(foe1, (s) => s && s.sd > foeBase.sd * 0.6, `${kind}: their hold should come back into view`);
    check(back, 'veil gone');
    await clear();
  }

  // ---- a blimp turned back by the weather, and theirs
  const blimp = await T((bar) => {
    const W = window.__brinkhold;
    const M = W.M;
    const F = M.sides[0];
    const b = W.B.launchBlimp(M, F, 3);
    W.fast(2);
    W.M.events.length = 0;
    return { ok: !!b, why: W.B.whyNoRaid(M, F, 1) };
  });
  check(blimp.ok, `setup: a blimp should have lifted off (${JSON.stringify(blimp)})`);
  await sleep(3300);
  await T(() => {
    const W = window.__brinkhold;
    W.B.startLull(W.M, 'gale', 100, 20);
    W.fast(0.5);
  });
  const bt = await toasts();
  check(bt.includes('The weather turned your blimp back: 3 soldiers are home again.'), `your blimp turned back: ${JSON.stringify(bt)}`);
  check((await T(() => window.__brinkhold.B.whyNoRaid(window.__brinkhold.M, window.__brinkhold.M.sides[0], 1))) === 'The weather keeps the blimps down', 'and blimps are kept down');
  await sleep(300);
  await T(() => window.__brinkhold.M.events.push({ t: 'blimpTurned', side: 1, id: 99, n: 2 }));
  await T(() => window.__brinkhold.fast(0));
  check((await toasts()).includes('The enemy blimp turned back for the weather.'), `their blimp turned back: ${JSON.stringify(await toasts())}`);
  await T(() => window.__brinkhold.M.events.push({ t: 'blimpTurned', side: 0, id: 98, n: 1 }));
  await T(() => window.__brinkhold.fast(0));
  check((await toasts()).includes('The weather turned your blimp back: 1 soldier is home again.'), `one soldier: ${JSON.stringify(await toasts())}`);
  await T(() => {
    const W = window.__brinkhold;
    W.M.wx.start = W.M.time; // the warning is over: the lull is on
    W.fast(0.2);
    W.M.wx.end = W.M.time; // and over
    W.fast(0.2);
    W.M.events.length = 0;
  });
  check(await T(() => window.__brinkhold.M.wx.phase === ''), 'setup: the lull should be over before the boons');

  // ---- boons
  // a hold that is not in a crisis, or the orders would be full of urgent lines and cut the boon's off
  await T(() => {
    const W = window.__brinkhold;
    const F = W.M.sides[0];
    F.byId.get(F.coreId).inv = { water: 150, food: 120, ore: 0, alloy: 40, shells: 0, missiles: 0, crystal: 0 };
    for (const cr of F.crew) cr.hp = 100;
    W.fast(4);
    W.M.events.length = 0;
  });
  await sleep(3300);
  await T(() => {
    const W = window.__brinkhold;
    W.B.startBoon(W.M, 'rich', 0);
    W.fast(0.1);
  });
  check((await toasts()).includes('A rich seam: mines dig twice the ore for 3:00.'), `rich: the toast: ${JSON.stringify(await toasts())}`);
  await closeMenu();
  const rich = await until(advice, (a) => a.some((t) => /^A rich seam: mines dig twice the ore for [0-3]:\d\d\.$/.test(t)), 'rich: the orders should carry the time left');
  await shot(`${tag}boon-rich`);
  await T(() => window.__brinkhold.fast(181));
  check((await toasts()).includes('The rich seam is spent.'), `rich: it ends: ${JSON.stringify(await toasts())}`);
  await until(advice, (a) => !a.some((t) => /rich seam/.test(t)), 'rich: the line goes with the boon');
  await sleep(3000);
  // their stores are full, ours have room: the toast must give our water (0 for them), not theirs
  await T(() => {
    const F1 = window.__brinkhold.M.sides[1];
    F1.byId.get(F1.coreId).inv = { water: 0, food: 5000, ore: 0, alloy: 0, shells: 0, missiles: 0, crystal: 0 };
    for (const r of F1.rooms) if (r.inv && r.type !== 'core') r.inv = { food: 5000 };
  });
  const waterBefore = await T(() => window.__brinkhold.M.sides[0].rooms.reduce((n, r) => n + ((r.inv && r.inv.water) || 0), 0));
  await T(() => {
    const W = window.__brinkhold;
    W.B.startBoon(W.M, 'dew', 0);
    W.fast(0.1);
  });
  const waterAfter = await T(() => window.__brinkhold.M.sides[0].rooms.reduce((n, r) => n + ((r.inv && r.inv.water) || 0), 0));
  const dew = (await toasts()).map((t) => /^Dew rain: (\d+) water in your stores, and condensers make double for 2:00\.$/.exec(t)).find(Boolean);
  check(dew && Number(dew[1]) > 0 && Math.abs(Number(dew[1]) - (waterAfter - waterBefore)) < 12, `dew: the toast should give the water (${JSON.stringify(await toasts())}, stores ${waterBefore} -> ${waterAfter})`);
  await until(advice, (a) => a.some((t) => /^Dew rain: condensers make double water for [0-2]:\d\d\.$/.test(t)), 'dew: the orders should carry the time left');
  await shot(`${tag}boon-dew`);
  await sleep(3000);
  await T(() => {
    const W = window.__brinkhold;
    W.B.startBoon(W.M, 'relief', 0);
    W.fast(0.1);
  });
  check((await toasts()).some((t) => /^A relief column has reached you: [34] new hands\.$/.test(t)), `relief for you: ${JSON.stringify(await toasts())}`);
  await sleep(300);
  await T(() => {
    const W = window.__brinkhold;
    W.B.startBoon(W.M, 'relief', 1);
    W.fast(0.1);
  });
  check((await toasts()).includes('A relief column has reached the enemy.'), `relief for them: ${JSON.stringify(await toasts())}`);

  // ---- help text mentions the weather
  await closeMenu();
  await T(() => document.querySelector('.bh-iconbtn[aria-label="Menu"]').click());
  await sleep(300);
  const helpBtn = page.locator(`${overlay} button`, { hasText: /help|how to play/i });
  check((await helpBtn.count()) > 0, 'the menu should have a help button');
  await click(helpBtn.first());
  await sleep(300);
  const help = await page.locator(`${overlay} .bh-help`).innerText();
  check(/Weather:/.test(help) && /silences the guns of both sides/.test(help), `the help should have a line on weather: ${help.slice(0, 200)}`);
  check(/covers everything but your own dug-out hold/.test(help), `and say what the weather covers: ${help.slice(0, 400)}`);
  await T(() => document.querySelector('.kit-overlay:not([hidden]) button') && document.querySelector('.kit-overlay:not([hidden]) button').click());

  // ---- a save from before weather: no weather text, no errors
  const old = await T(() => {
    const W = window.__brinkhold;
    W.start({ seed: 7, diff: 'normal' });
    const s = JSON.parse(JSON.stringify(W.B.serialise(W.M)));
    delete s.wx;
    s.ceasefire = 300;
    return s;
  });
  await T(() => (location.hash = '/')); // leaving saves the running siege: write ours after that
  await page.waitForFunction(() => !window.__brinkhold);
  await T(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [SAVE, old]);
  await T(() => (location.hash = '/play/brinkhold'));
  await page.waitForFunction(() => window.__brinkhold && window.__brinkhold.M);
  await sleep(300);
  await T(() => window.__brinkhold.setPaused(true));
  check(await T(() => window.__brinkhold.M.wx === null && !window.__brinkhold.B.lullOn(window.__brinkhold.M) && window.__brinkhold.B.gunsSilent(window.__brinkhold.M)), 'a restored save with no weather has none, and its ceasefire still holds the guns');
  await closeMenu();
  await sleep(600);
  const adv1 = await advice();
  check(adv1.some((t) => /^Ceasefire: /.test(t)) && !adv1.some((t) => /gale|eclipse|ion storm|fog|lull|silent/i.test(t)), `no weather in the orders: ${JSON.stringify(adv1)}`);
  const bar1 = await topBar();
  check(bar1.label === 'Ceasefire', `the bar just says Ceasefire: ${JSON.stringify(bar1)}`);
  const foe2 = await core(1);
  await until(foe2, (s) => s && s.sd > 14, 'with no weather their hold is not veiled in the ceasefire');
  await T(() => window.__brinkhold.fast(30));
  check((await toasts()).every((t) => !/gale|eclipse|ion|fog|lull/i.test(t)), 'no weather toast');
}

(async () => {
  await run('brinkhold-weather-ui', async (page, { shot }) => suite(page, shot, false), { query: '?debug', viewport: { width: 1280, height: 760 } });
  await run('brinkhold-weather-ui-phone', async (page, { shot }) => suite(page, shot, true), { query: '?debug', device: 'iPhone 13' });
})();
