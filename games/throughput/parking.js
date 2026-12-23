// Throughput: where cars go when they aren't on the road. Plain script: adds WorkGames.throughput.createParking().
//
// The traffic engine only knows about cars on roads. This gives them somewhere to come from and go
// to: drives beside the houses, bays in front of workplaces, and the road beyond the edge of the map.
// It is all for show, with one exception: a car backing out of a drive really does hold up the road.
(function (WG) {
  'use strict';
  const TP = WG.throughput;
  const { clamp, ss, along, polyline, bezierPts } = TP;

  // Bays in front of each kind of place: [distance out from the middle, which side of the drive].
  // `gate` is the way into the building, for lorries and for when the bays are full.
  const LOTS = {
    office: { bays: [[20, 1], [15, 1], [20, -1], [10, 1], [15, -1]], gate: [-1, 0] },
    shop: { bays: [[17, 1], [17, -1], [12, 1], [12, -1]], gate: [-1, 0] },
    school: { bays: [[24, -1], [24, 1], [19, -1], [19, 1], [14, -1]], gate: [-7, 0] },
    factory: { bays: [[27, 1], [27, -1], [22, 1], [22, -1], [17, 1], [17, -1]], gate: [10, 0] },
    depot: { bays: [[24, 1], [24, -1], [19, 1], [19, -1]], gate: [4, 4] },
    farm: { bays: [[24, 1], [24, -1], [19, 1], [19, -1]], gate: [0, -11] },
    lake: { bays: [[18, 1], [19, -1], [13, 1]], gate: null },
    green: { bays: [[23, 1], [23, -1], [18, 1], [18, -1]], gate: null },
  }; // prettier-ignore
  const BAY = 9.7; // from the middle of the drive to the middle of a bay
  TP.LOTS = LOTS;
  TP.BAY = BAY;

  // Houses: which model, and how far its drive is from the middle of the house. Flats have a garage door instead.
  const DRIVE = [11, 9.8, 11.8, 11.6, 0];
  const SLOT = [-3.6, 6]; // where the two cars on a drive stand, measured towards the road
  TP.SLOT = SLOT;
  TP.homeStyle = (h) => (h.big ? 4 : h.cars > 2 ? 2 + (h.seed % 2) : h.seed % 2);
  TP.homeFlip = (h) => ((h.seed >> 3) % 2 ? -1 : 1); // half of them are mirrored
  TP.driveOf = (h) => DRIVE[TP.homeStyle(h)];
  /** The address drivers use: the end of the drive, not the middle of the house. */
  TP.driveSpot = (h) => ({ seg: h.at.seg, d: h.at.d + TP.driveOf(h) * TP.homeFlip(h) * h.at.side, side: h.at.side, pull: -2.5 });

  TP.createParking = function (city) {
    const hill = city.land.hill;
    const lots = new Map(); // place id -> which bays are taken
    const ghosts = []; // cars that have left the road and are still putting themselves away
    const now = () => city.sim.time;

    /** A point in the yard of something standing at `o`, in its own directions: x towards the road. */
    const yard = (o, x, z, turn, flip = 1) => {
      const c = Math.cos(o.ang);
      const s = Math.sin(o.ang);
      return { x: o.x + c * x - s * z * flip, y: o.y + s * x + c * z * flip, ang: o.ang + turn * flip };
    };
    /** One stretch of a manoeuvre from pose a to pose b. back: the car is reversing. */
    function leg(a, b, back, pace, from = 0.5) {
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      const k = back ? -1 : 1;
      const r = d * 0.42 * k;
      const at = (p, m) => ({ x: p.x + Math.cos(p.ang) * r * m, y: p.y + Math.sin(p.ang) * r * m });
      const pl = polyline(bezierPts(a, at(a, 1), at(b, -1), b, 14));
      return { pl, back, T: clamp(pl.len / pace, 0.3, 4), from };
    }
    /** Where a car is along its manoeuvre, t seconds in. Returns false once it has finished. */
    function pose(g, t, out) {
      let e = null;
      let u = t;
      for (const l of g.legs) {
        e = l;
        if (u < l.T) break;
        u -= l.T;
      }
      const done = u >= e.T;
      const k = clamp(u / e.T, 0, 1);
      // Some start already moving and only slow down; the rest gather speed first.
      const s = e.from === 1 ? k : e.from ? 1 - Math.pow(1 - k, 1 + e.from) : k * k * (3 - 2 * k);
      along(e.pl, e.pl.len * s, out);
      if (e.back) out.ang += Math.PI;
      const c = Math.cos(out.ang) * g.len * 0.4;
      const w = Math.sin(out.ang) * g.len * 0.4;
      const a = hill(out.x + c, out.y + w);
      const b = hill(out.x - c, out.y - w);
      out.h = (a + b) / 2 + 0.12;
      out.slope = (a - b) / (g.len * 0.8);
      out.z = 0;
      out.fade = g.fade === 'in' ? ss(0, 0.5, t) : g.fade === 'out' ? 1 - ss(g.T - 0.45, g.T, t) : 1;
      return !done;
    }
    const total = (g) => ((g.T = g.legs.reduce((n, l) => n + l.T, 0)), g);
    const bodyOf = (v) => ({ kind: v.kind, len: v.len, wid: v.wid, truck: v.truck, paint: v.paint, id: v.id });
    function send(v, legs, fade) {
      const g = total({ ...bodyOf(v), t0: now(), legs, fade });
      ghosts.push(g);
      return g.T;
    }

    // ---------------------------------------------------------------- bays
    const lotOf = (p) => {
      if (!lots.has(p.id)) lots.set(p.id, LOTS[p.type].bays.map(() => false));
      return lots.get(p.id);
    };
    const take = (p) => {
      const l = lotOf(p);
      const i = l.indexOf(false);
      if (i >= 0) l[i] = true;
      return i;
    };
    const free = (p, i) => {
      if (i >= 0) lotOf(p)[i] = false;
    };
    const bayPose = (p, i) => {
      const [x, side] = LOTS[p.type].bays[i];
      return yard(p, x, side * BAY, (-side * Math.PI) / 2);
    };
    const gatePose = (p, len, out) => {
      const [x, z] = LOTS[p.type].gate || [2, 0];
      return yard(p, x - (LOTS[p.type].gate ? len / 2 + 0.8 : 0), z, out ? 0 : Math.PI);
    };

    const park = {
      ghosts, pose, take, free, bayPose,
      /** Off the road and into a bay, or on into the building. who.bay and who.in say where and when. */
      intoPlace(v, p, who) {
        const i = v.truck && v.len > 12 ? -1 : take(p);
        let T;
        if (i < 0) T = send(v, [leg(v.at, gatePose(p, v.len), false, 11, 1)], LOTS[p.type].gate && v.len < 16 ? null : 'out');
        else {
          // Past the bay, then back in, so it's facing the right way to leave.
          const [x, side] = LOTS[p.type].bays[i];
          const q = yard(p, x - 5.5, -side * 0.6, Math.PI);
          T = send(v, [leg(v.at, q, false, 10), leg(q, bayPose(p, i), true, 9, 0)]);
        }
        if (who) Object.assign(who, { bay: i, in: now() + T });
        else free(p, i);
      },
      /** Out of a bay (or the building) and onto the drive, where the engine has already put it. */
      outOfPlace(v, p, bay) {
        free(p, bay);
        const at = city.sim.posOf(v, {});
        const from = bay >= 0 ? bayPose(p, bay) : gatePose(p, v.len, true);
        v.park = total({ len: v.len, legs: [leg(from, at, false, 11, 0)], fade: bay >= 0 ? null : 'in', blend: true });
      },
      /** Up the drive of a house. n: how many cars are standing there already. */
      intoHome(v, h, n) {
        const style = TP.homeStyle(h);
        if (style === 4) return send(v, [leg(v.at, yard(h, 0.6, 0, Math.PI), false, 10)]);
        // No room, or (n < 0) nobody in for the car to belong to: it goes out of sight instead of standing there.
        const hide = n < 0 || n >= SLOT.length;
        return send(v, [leg(v.at, yard(h, n < 0 ? SLOT[0] : hide ? 10 : SLOT[n], TP.driveOf(h), Math.PI, TP.homeFlip(h)), false, 10)], hide ? 'out' : null);
      },
      /** Back out of the drive. The road has to wait for it. */
      outOfHome(v, h, n) {
        const at = city.sim.posOf(v, {});
        if (TP.homeStyle(h) === 4) {
          v.park = total({ len: v.len, legs: [leg(yard(h, 0.6, 0, 0), at, false, 11, 0)] });
          v.hold = now() + v.park.T;
          return;
        }
        const x = n > 0 ? SLOT[Math.min(n, SLOT.length) - 1] : SLOT[1];
        v.park = total({ len: v.len, legs: [leg(yard(h, x, TP.driveOf(h), Math.PI, TP.homeFlip(h)), at, true, 11, 0)], fade: n > 0 ? null : 'in' });
        v.hold = now() + v.park.T;
      },
      /** In over the edge of the map. */
      overEdge(v) {
        v.park = { edge: true, T: 1.1, len: v.len };
      },
      /** Off over the edge of the map. The view stops drawing whatever is past it. */
      offEdge(v) {
        const a = v.at;
        const far = v.len + 8;
        const b = { x: a.x + Math.cos(a.ang) * far, y: a.y + Math.sin(a.ang) * far, ang: a.ang };
        send(v, [leg(a, b, false, Math.max(8, v.v), 1)]);
      },
      /** Nowhere to go: fade away on the spot. */
      vanish(v) {
        send(v, [{ pl: polyline([v.at, { x: v.at.x + Math.cos(v.at.ang) * 0.5, y: v.at.y + Math.sin(v.at.ang) * 0.5 }]), T: 0.6, from: 1 }], 'out');
      },
      /** Where to draw a car the engine is driving, allowing for how it joined the road. */
      place(v, out) {
        city.sim.posOf(v, out);
        out.fade = 1;
        const g = v.park;
        if (!g) return out;
        const t = now() - v.born;
        if (t >= g.T) {
          v.park = null;
          return out;
        }
        if (g.edge) {
          const back = (v.len + 3) * Math.pow(1 - t / g.T, 2);
          out.x -= Math.cos(out.ang) * back;
          out.y -= Math.sin(out.ang) * back;
          return out;
        }
        const to = { x: out.x, y: out.y, ang: out.ang, h: out.h, slope: out.slope };
        pose(g, t, out);
        if (g.blend) {
          const k = ss(0.35, 1, t / g.T);
          for (const q of ['x', 'y', 'h', 'slope']) out[q] += (to[q] - out[q]) * k;
          out.ang += Math.atan2(Math.sin(to.ang - out.ang), Math.cos(to.ang - out.ang)) * k;
        } else out.h += (to.h - out.h) * ss(0.4, 1, t / g.T);
        return out;
      },
      tidy() {
        const t = now();
        for (let i = ghosts.length - 1; i >= 0; i--) if (t - ghosts[i].t0 >= ghosts[i].T) ghosts.splice(i, 1);
      },
      /** How many cars are standing on a home's drive. */
      atHome(h) {
        let n = 0;
        for (const w of city.workers) if (w.home === h && w.st === 'home') n++;
        return Math.max(0, n - (h.errands || 0));
      },
      /** Call fn(pose, paint, len) for every parked car. */
      eachParked(fn) {
        const t = now();
        const seen = new Map();
        for (const w of city.workers) {
          if (w.in > t) continue;
          if (w.st === 'home' && w.home.at) seen.set(w.home, (seen.get(w.home) || 0) + 1);
          else if (w.st === 'work' && w.bay >= 0) fn(standing(bayPose(w.place, w.bay)), w.paint);
        }
        for (const [h, all] of seen) {
          if (TP.homeStyle(h) === 4) continue;
          const n = Math.min(SLOT.length, all - (h.errands || 0));
          for (let i = 0; i < n; i++) fn(standing(yard(h, SLOT[i], TP.driveOf(h), Math.PI, TP.homeFlip(h))), h.seed);
        }
        for (const v of city.visits) if (v.bay >= 0 && v.in <= t) fn(standing(bayPose(v.place, v.bay)), v.paint);
      },
    }; // prettier-ignore
    function standing(p) {
      const c = Math.cos(p.ang) * 3.6;
      const s = Math.sin(p.ang) * 3.6;
      const a = hill(p.x + c, p.y + s);
      const b = hill(p.x - c, p.y - s);
      p.h = (a + b) / 2 + 0.12;
      p.slope = (a - b) / 7.2;
      return p;
    }
    return park;
  };
})(window.WorkGames);
