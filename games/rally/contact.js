// Rally: how well each tyre stays on the ground. No page code, so it also runs in Node.
//
//   const rec = Rally.makeRecorder(car, (i) => name of the section that point i of the road is in, or null);
//   rec.step();                 // after every car.step()
//   rec.report('washboard');    // [front left, front right, rear left, rear right], see below; no name: all of it
//   rec.strips                  // the last seconds, tyre by tyre, for drawing
//   rec.clear();
//
// Each tyre is counted in the section that the tyre itself is in: the front ones enter it first. A section that is driven
// again starts again. What a report says:
//   down     share of the time the tyre touches the ground at all
//   light    share of the time it carries less than a fifth of its resting load: it touches, but hardly grips
//   spread   how much the load jumps about (rms), as a share of the resting load. This is the dynamic load coefficient that
//            road engineers use. Up to about 0.25 a tyre stays down; from about 0.3 it starts to leave the ground
//   hop      the longest time in the air, in seconds, and `hops`, how many of 15 ms or more
//   top      the hardest hit, as a multiple of the resting load
//   stops    how often the suspension ran into its bump stop
//   time, speed (km/h on average)
// and rec.ride(name): how hard the body itself is shaken up and down, rms in g.
(() => {
  const Rally = (globalThis.Rally = globalThis.Rally || {});
  const { DT } = Rally;
  const HOP = 0.015;
  const ALL = '*';
  const SLOT = 0.02; // seconds in one point of a strip
  const SPAN = 200; // points in a strip: 4 seconds

  function makeRecorder(car, where = () => null) {
    const S = car.spec;
    const base = S.front + S.rear;
    const rest = [0, 1, 2, 3].map((i) => (((i < 2 ? S.rear : S.front) / base) * S.mass * 9.81) / 2);
    const page = () => ({ n: 0, air: 0, light: 0, sq: 0, top: 0, hop: 0, hops: 0, stops: 0, way: 0 });
    const fresh = () => ({ n: 0, shake: 0, wheels: rest.map(page) });
    let books = new Map();
    const book = (id) => books.get(id) || books.set(id, fresh()).get(id);
    const now = rest.map(() => ({ air: 0, deep: false, id: null }));
    // Of every slot the lowest and highest load are kept, so that a short hop cannot fall between two points.
    const strips = { slot: SLOT, span: SPAN, at: 0, rest, low: rest.map(() => new Float32Array(SPAN).fill(NaN)), high: rest.map(() => new Float32Array(SPAN).fill(NaN)), air: rest.map(() => new Float32Array(SPAN)) };
    let ticks = 0;
    const per = Math.round(SLOT / DT);

    function step() {
      if (ticks++ % per === 0) {
        strips.at = (strips.at + 1) % SPAN;
        for (let i = 0; i < 4; i++) {
          strips.low[i][strips.at] = Infinity;
          strips.high[i][strips.at] = 0;
          strips.air[i][strips.at] = 0;
        }
      }
      for (let i = 0; i < 4; i++) {
        const w = car.wheels[i];
        const load = w.load;
        strips.low[i][strips.at] = Math.min(strips.low[i][strips.at], load);
        strips.high[i][strips.at] = Math.max(strips.high[i][strips.at], load);
        const id = where(w.g.i);
        const mine = now[i];
        if (id !== mine.id) {
          mine.id = id;
          if (id != null) {
            const b = book(id);
            b.wheels[i] = page();
            if (i === 0) b.n = b.shake = 0;
          }
        }
        if (!w.down) strips.air[i][strips.at] += 1 / per;
        const before = mine.air;
        mine.air = w.down ? 0 : before + DT;
        const bang = w.deep && !mine.deep;
        mine.deep = w.deep;
        for (const key of id == null ? [ALL] : [ALL, id]) {
          const b = book(key);
          const q = b.wheels[i];
          q.n++;
          q.sq += (load - rest[i]) ** 2;
          if (load > q.top) q.top = load;
          if (load < rest[i] * 0.2) q.light++;
          if (!w.down) q.air++;
          if (mine.air > q.hop) q.hop = mine.air;
          if (before < HOP && mine.air >= HOP) q.hops++;
          if (bang) q.stops++;
          q.way += car.speed * DT;
          if (i === 0) {
            b.n++;
            b.shake += (car.lift - 1) ** 2;
          }
        }
      }
    }
    function report(id = ALL) {
      const b = books.get(id);
      if (!b) return null;
      return b.wheels.map((q, i) => {
        const n = Math.max(1, q.n);
        return { down: 1 - q.air / n, light: q.light / n, spread: Math.sqrt(q.sq / n) / rest[i], hop: q.hop, hops: q.hops, top: q.top / rest[i], stops: q.stops, time: q.n * DT, speed: (q.way / Math.max(DT, q.n * DT)) * 3.6 };
      });
    }
    const ride = (id = ALL) => {
      const b = books.get(id);
      return b && b.n ? Math.sqrt(b.shake / b.n) : 0;
    };
    function clear() {
      books = new Map();
      for (const m of now) Object.assign(m, { air: 0, id: null });
      for (let i = 0; i < 4; i++) {
        strips.low[i].fill(NaN);
        strips.high[i].fill(NaN);
      }
    }
    /** Share of the last seconds that a tyre was on the ground. */
    function lately(i) {
      let n = 0;
      let air = 0;
      for (let j = 0; j < SPAN; j++) {
        if (j === strips.at || Number.isNaN(strips.low[i][j])) continue;
        n++;
        air += strips.air[i][j];
      }
      return n ? 1 - air / n : 1;
    }
    return { step, report, ride, clear, lately, strips };
  }

  Object.assign(Rally, { makeRecorder });
})();
