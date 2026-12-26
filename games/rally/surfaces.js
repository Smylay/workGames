// Rally: what the road is made of. No page code, so it also runs in Node.
//
// Every number that makes one surface feel unlike another is in SURFACES, and the car knows nothing about surfaces
// except these fields. They describe a tyre you would really fit for that surface (studs on snow and ice).
//
//   mu      grip at the best slip, as a share of the load on the wheel
//   angle   slip angle (degrees) where the tyre grips best. Small: grip comes at once and goes at once. Large: the car
//           has to be sideways to turn
//   slip    the same for wheelspin and locking: 0.1 is a wheel turning 10% faster than the road goes by
//   slide   grip left when the tyre slides far past its best. 1 would mean that a slide costs nothing
//   build   how steeply grip rises from nothing. 1.6 is lazy, 2.6 is sharp
//   plough  extra drag from pushing loose stuff sideways or ahead of a locked wheel. It keeps growing with the slide
//   roll    rolling resistance, as a share of the load
//   lag     metres the wheel rolls before a change of slip is felt in full
//   load    grip lost as the load on one wheel grows. This is what makes roll stiffness matter
//   rough   how bumpy, as the coefficient of ISO 8608 road classes (millionths of a m³): 16 is a new motorway,
//           256 an average road, 1024 a poor one, 4096 a very poor one
//   spray   what the wheels throw up: 'dust', 'mud', 'snow', 'water' or null
//
// Where the shapes come from. Loose gravel: locked wheels stop sooner than ABS, by about a fifth (NHTSA, SAE
// 1999-01-1287), which is `plough`. Ice: side force has a peak and then falls; snow: it goes on rising with the angle
// (Coutermarsh and Shoop, SAE 2010-01-0374 and before), which is `slide`, `angle` and `plough`. The grip levels are
// ordinary textbook ranges, picked so that times and distances come out right (t-rally-physics.cjs prints them).
(() => {
  const Rally = (globalThis.Rally = globalThis.Rally || {});

  const SURFACES = {
    tarmac: { name: 'Tarmac', mu: 1.04, angle: 7, slip: 0.1, slide: 0.8, build: 2.4, plough: 0, roll: 0.014, lag: 0.32, load: 0.12, rough: 30, spray: null },
    wet: { name: 'Wet tarmac', mu: 0.72, angle: 6, slip: 0.085, slide: 0.74, build: 2.5, plough: 0, roll: 0.017, lag: 0.3, load: 0.1, rough: 30, spray: 'water' },
    hardpack: { name: 'Hard gravel', mu: 0.68, angle: 11, slip: 0.15, slide: 0.88, build: 2.1, plough: 0.03, roll: 0.022, lag: 0.34, load: 0.07, rough: 420, spray: 'dust' },
    gravel: { name: 'Loose gravel', mu: 0.54, angle: 17, slip: 0.24, slide: 0.95, build: 1.8, plough: 0.14, roll: 0.042, lag: 0.42, load: 0.04, rough: 1300, spray: 'dust' },
    mud: { name: 'Mud', mu: 0.42, angle: 15, slip: 0.26, slide: 0.9, build: 1.75, plough: 0.12, roll: 0.075, lag: 0.45, load: 0.03, rough: 1600, spray: 'mud' },
    snow: { name: 'Snow', mu: 0.4, angle: 13, slip: 0.18, slide: 0.93, build: 1.9, plough: 0.09, roll: 0.034, lag: 0.38, load: 0.04, rough: 320, spray: 'snow' },
    ice: { name: 'Ice', mu: 0.24, angle: 5, slip: 0.06, slide: 0.74, build: 2.3, plough: 0, roll: 0.014, lag: 0.3, load: 0.05, rough: 110, spray: null },
    grass: { name: 'Grass', mu: 0.5, angle: 10, slip: 0.14, slide: 0.82, build: 2, plough: 0.07, roll: 0.06, lag: 0.38, load: 0.05, rough: 1900, spray: 'mud' },
    // Beside the road only: a heap of soft snow. Leaning on it slows the car more than it hurts it.
    drift: { name: 'Snowbank', mu: 0.34, angle: 16, slip: 0.25, slide: 0.95, build: 1.7, plough: 0.4, roll: 0.24, lag: 0.45, load: 0.03, rough: 1500, spray: 'snow' },
  };
  // What rain makes of them. Not to be laid by hand: they come with the weather. Snow, ice and mud stay what they are.
  Object.assign(SURFACES, {
    slick: { name: 'Wet hard gravel', mu: 0.56, angle: 10, slip: 0.14, slide: 0.83, build: 2.15, plough: 0.03, roll: 0.03, lag: 0.36, load: 0.07, rough: 420, spray: 'water' },
    sodden: { name: 'Wet loose gravel', mu: 0.48, angle: 16, slip: 0.23, slide: 0.94, build: 1.8, plough: 0.13, roll: 0.05, lag: 0.43, load: 0.04, rough: 1300, spray: 'water' },
    soaked: { name: 'Wet grass', mu: 0.36, angle: 9, slip: 0.13, slide: 0.78, build: 2, plough: 0.06, roll: 0.07, lag: 0.4, load: 0.05, rough: 1900, spray: 'mud' },
  });
  const IN_RAIN = { tarmac: 'wet', hardpack: 'slick', gravel: 'sodden', grass: 'soaked' };
  // the ones a player can lay on the whole test road, in the order of the number keys
  const PICK = ['tarmac', 'wet', 'hardpack', 'gravel', 'mud', 'snow', 'ice', 'grass'];
  const FIELDS = ['mu', 'kx', 'ky', 'B', 'C', 'E', 'slide', 'plough', 'roll', 'lag', 'load', 'rough'];

  /**
   * The grip curve is the Magic Formula, sin(C·atan(Bρ − E(Bρ − atan Bρ))), scaled so that ρ = 1 is the best slip and
   * the top is 1. C, B and E follow from `slide` and `build`. Call this again after changing a surface (the tuning panel does).
   */
  function shape(s) {
    s.kx = s.slip;
    s.ky = Math.tan((s.angle * Math.PI) / 180);
    s.C = 2 - (2 / Math.PI) * Math.asin(Math.min(0.995, s.slide));
    s.B = s.build / s.C;
    s.E = (s.B - Math.tan(Math.PI / (2 * s.C))) / (s.B - Math.atan(s.B));
    return s;
  }
  for (const [id, s] of Object.entries(SURFACES)) shape(Object.assign(s, { id }));

  /** Share of the best grip at slip ρ, for a surface or a blend of two. */
  function curve(s, rho) {
    const b = s.B * rho;
    return Math.sin(s.C * Math.atan(b - s.E * (b - Math.atan(b))));
  }

  const blank = () => Object.fromEntries([...FIELDS.map((f) => [f, 0]), ['a', SURFACES.tarmac], ['b', SURFACES.tarmac], ['t', 0]]);

  /** Write the blend of a (t = 0) and b (t = 1) into out. Wheels on the edge of the road feel half of each. */
  function blend(out, a, b, t) {
    out.a = a;
    out.b = b;
    out.t = t;
    if (t <= 0 || a === b) for (let i = 0; i < FIELDS.length; i++) out[FIELDS[i]] = a[FIELDS[i]];
    else if (t >= 1) for (let i = 0; i < FIELDS.length; i++) out[FIELDS[i]] = b[FIELDS[i]];
    else for (let i = 0; i < FIELDS.length; i++) out[FIELDS[i]] = a[FIELDS[i]] + (b[FIELDS[i]] - a[FIELDS[i]]) * t;
    return out;
  }

  Object.assign(Rally, { SURFACES, IN_RAIN, PICK, shape, curve, blend, blankSurface: blank });
})();
