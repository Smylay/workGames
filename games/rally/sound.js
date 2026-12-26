// Rally: the sound, all made here. Half of driving by feel is hearing: revs for the gears, and the tyres for the grip.
//
//   const sound = Rally.makeSound();
//   sound.on = true;              // needs a click or a key press first, or the browser keeps it quiet
//   sound.frame(car);             // every frame
//   sound.hush();                 // paused
//   sound.close();
//
// The engine is three short recordings of a four-cylinder, made below at 2,200, 4,000 and 6,200 rpm. They are played
// faster or slower to match the revs and faded into each other, so the body of the sound stays put while the pitch moves.
(() => {
  const Rally = (globalThis.Rally = globalThis.Rally || {});
  const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);

  // For each surface: rolling noise [pitch Hz, loudness], sliding noise [pitch, sharpness, loudness], stones against the floor
  const VOICES = {
    tarmac: { roll: [260, 0.16], slide: [980, 9, 0.5], stones: 0 },
    wet: { roll: [1500, 0.2], slide: [1250, 2.5, 0.22], stones: 0 },
    hardpack: { roll: [420, 0.42], slide: [1500, 0.8, 0.34], stones: 0.35 },
    gravel: { roll: [620, 0.62], slide: [1900, 0.6, 0.5], stones: 1 },
    mud: { roll: [240, 0.5], slide: [420, 0.8, 0.45], stones: 0.12 },
    snow: { roll: [330, 0.36], slide: [760, 0.7, 0.3], stones: 0 },
    ice: { roll: [900, 0.1], slide: [3100, 2.2, 0.16], stones: 0 },
    grass: { roll: [300, 0.42], slide: [560, 0.7, 0.36], stones: 0.08 },
    drift: { roll: [260, 0.6], slide: [520, 0.7, 0.42], stones: 0 },
    slick: { roll: [700, 0.4], slide: [1300, 0.9, 0.3], stones: 0.2 },
    sodden: { roll: [760, 0.56], slide: [1500, 0.7, 0.42], stones: 0.6 },
    soaked: { roll: [420, 0.44], slide: [620, 0.7, 0.36], stones: 0.04 },
  };
  const LOOPS = [2200, 4000, 6200];

  function makeSound() {
    let ctx = null;
    let out = null;
    let parts = null;
    let on = false;
    let lastGas = 0;
    let boost = 0;

    function noise(seconds, colour = 0) {
      const n = Math.round(ctx.sampleRate * seconds);
      const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = buffer.getChannelData(0);
      let low = 0;
      for (let i = 0; i < n; i++) {
        const w = Math.random() * 2 - 1;
        low += (w - low) * 0.12;
        d[i] = colour ? low * 2.6 : w;
      }
      // Fade the end into the start, so that the loop has no click.
      const f = Math.round(ctx.sampleRate * 0.05);
      for (let i = 0; i < f; i++) d[i] = d[i] * (i / f) + d[n - f + i] * (1 - i / f);
      return { buffer, end: (n - f) / ctx.sampleRate };
    }

    /** A dozen turns of a four-cylinder engine: each cylinder a little different from the next. */
    function engineLoop(rpm) {
      const rate = ctx.sampleRate;
      const cycles = 12;
      const cycle = 120 / rpm; // seconds for all four cylinders to fire
      const n = Math.round(cycles * cycle * rate);
      const buffer = ctx.createBuffer(1, n, rate);
      const d = buffer.getChannelData(0);
      const loud = [1, 0.8, 0.94, 0.74];
      const late = [0, 0.012, -0.008, 0.016];
      const body = [[92, 9, 1], [185, 16, 0.75], [410, 34, 0.42], [960, 80, 0.2], [2300, 190, 0.08]]; // pitch, damping, loudness
      const dice = Rally.dice(rpm);
      for (let k = 0; k < cycles * 4; k++) {
        const start = ((k + late[k % 4] + (dice() - 0.5) * 0.02) * cycle * rate) / 4;
        const gain = loud[k % 4] * (0.9 + dice() * 0.2);
        const len = Math.round(rate * 0.09);
        for (let i = 0; i < len; i++) {
          const t = i / rate;
          let v = Math.exp(-t * 420) * 0.9;
          for (const [f, damp, a] of body) v += a * Math.exp(-t * damp * 2.2) * Math.sin(2 * Math.PI * f * t);
          v += (dice() * 2 - 1) * 0.35 * Math.exp(-t * 260);
          d[(((Math.round(start) + i) % n) + n) % n] += v * gain;
        }
      }
      let top = 0;
      let mean = 0;
      for (let i = 0; i < n; i++) mean += d[i] / n;
      for (let i = 0; i < n; i++) top = Math.max(top, Math.abs((d[i] -= mean)));
      for (let i = 0; i < n; i++) d[i] = Math.tanh((d[i] / top) * 1.9) * 0.6;
      return buffer;
    }

    function start() {
      if (ctx) return;
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      ctx = new Ctx();
      const press = ctx.createDynamicsCompressor();
      press.threshold.value = -14;
      press.ratio.value = 5;
      out = ctx.createGain();
      out.gain.value = 0;
      out.connect(press).connect(ctx.destination);
      const gain = (v, to = out) => {
        const g = ctx.createGain();
        g.gain.value = v;
        g.connect(to);
        return g;
      };
      const filter = (type, f, q, to) => {
        const b = ctx.createBiquadFilter();
        b.type = type;
        b.frequency.value = f;
        b.Q.value = q;
        b.connect(to);
        return b;
      };
      const loop = (buffer, to, end) => {
        const s = ctx.createBufferSource();
        s.buffer = buffer;
        s.loop = true;
        if (end) s.loopEnd = end;
        s.connect(to);
        s.start(0, Math.random() * (end || buffer.duration) * 0.9);
        return s;
      };
      const white = noise(2);
      const brown = noise(2, 1);

      const engine = gain(0);
      const mouth = filter('lowpass', 1200, 0.8, engine);
      const loops = LOOPS.map((rpm) => {
        const g = gain(0, mouth);
        return { rpm, gain: g, source: loop(engineLoop(rpm), g) };
      });
      const gears = gain(0);
      const cog = ctx.createOscillator();
      cog.type = 'triangle';
      cog.connect(gears);
      cog.start();
      const cog2 = ctx.createOscillator();
      cog2.type = 'sine';
      cog2.connect(gears);
      cog2.start();
      const whistle = gain(0);
      const whistleTone = filter('bandpass', 5000, 14, whistle);
      loop(white.buffer, whistleTone, white.end);
      const roll = gain(0);
      const rollTone = filter('lowpass', 500, 0.5, roll);
      loop(brown.buffer, rollTone, brown.end);
      const slide = gain(0);
      const slideTone = filter('bandpass', 1500, 1, slide);
      loop(white.buffer, slideTone, white.end);
      const wind = gain(0);
      loop(brown.buffer, filter('lowpass', 480, 0.4, wind), brown.end);
      const rain = gain(0);
      loop(white.buffer, filter('highpass', 2600, 0.3, rain), white.end);
      parts = { rain, engine, mouth, loops, gears, cog, cog2, whistle, whistleTone, roll, rollTone, slide, slideTone, wind, white };
    }

    /** One short burst of filtered noise: a pop, a stone, a thump. */
    function burst(freq, q, loud, seconds, type = 'bandpass', delay = 0) {
      if (!ctx || !on) return;
      const t = ctx.currentTime + delay;
      const s = ctx.createBufferSource();
      s.buffer = parts.white.buffer;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(loud, t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + seconds);
      s.connect(f).connect(g).connect(out);
      s.start(t, Math.random() * 1.5, seconds + 0.02);
    }

    let pops = 0;
    function frame(car, dt = 1 / 60, raining = false) {
      if (!on || !ctx || !parts) return;
      const now = ctx.currentTime;
      const set = (param, v, lag = 0.03) => param.setTargetAtTime(v, now, lag);
      const p = parts;
      const rpm = car.rpm;
      const gas = car.throttle;
      // Engine: fade between the two nearest recordings.
      for (let i = 0; i < 3; i++) {
        const at = LOOPS[i];
        const low = i ? LOOPS[i - 1] : 0;
        const high = i < 2 ? LOOPS[i + 1] : 1e9;
        const near = rpm <= at ? (i ? clamp((rpm - low) / (at - low)) : 1) : i < 2 ? clamp(1 - (rpm - at) / (high - at)) : 1;
        set(p.loops[i].gain.gain, Math.sin((near * Math.PI) / 2), 0.02);
        set(p.loops[i].source.playbackRate, rpm / at, 0.012);
      }
      const push = car.cut > 0 || car.shifting > 0 ? 0.15 : gas;
      set(p.engine.gain, 0.2 + 0.3 * push + 0.1 * clamp(rpm / 7000), 0.025);
      set(p.mouth.frequency, 420 + rpm * 0.16 + push * (900 + rpm * 0.42), 0.03);
      const shaft = Math.abs(car.wheels.reduce((sum, w) => sum + w.spin, 0) / 4) * Math.abs(car.spec.gears[car.gear + 1] || 5);
      set(p.cog.frequency, 30 + shaft * 1.9, 0.02);
      set(p.cog2.frequency, 30 + shaft * 2.87, 0.02);
      set(p.gears.gain, 0.03 * clamp(shaft / 500) * (0.35 + 0.65 * Math.abs(gas - 0.1)), 0.05);
      set(p.whistleTone.frequency, 3200 + car.boost * 5200, 0.05);
      set(p.whistle.gain, 0.16 * car.boost ** 2 * (0.4 + 0.6 * gas), 0.05);
      // Lifting off: the turbo sneezes and the exhaust pops.
      if (lastGas > 0.7 && gas < 0.35 && boost > 0.6) burst(2600, 0.8, 0.22, 0.16, 'highpass');
      if (gas < 0.2 && rpm > 4000 && car.forward > 5) {
        pops += dt * 13;
        if (pops > 1) {
          pops = Math.random() * 0.8;
          if (Math.random() < 0.6) burst(240 + Math.random() * 260, 1.2, 0.5 + Math.random() * 0.4, 0.07, 'lowpass');
        }
      }
      lastGas += (gas - lastGas) * 0.35;
      boost = car.boost;

      // Tyres: the loudest wheel sets the tone.
      let rub = 0;
      let down = 0;
      let voice = VOICES.tarmac;
      let most = -1;
      for (const w of car.wheels) {
        if (!w.down) continue;
        down++;
        const s = w.g.surface;
        const k = clamp((w.rho - 0.55) / 1.6) * clamp(w.rub / 5) * clamp(w.load / 3500, 0, 1.4);
        rub = Math.max(rub, k);
        if (w.load > most) {
          most = w.load;
          voice = VOICES[(s.t > 0.5 ? s.b : s.a).id];
        }
      }
      const pace = clamp(car.speed / 38);
      set(p.rollTone.frequency, voice.roll[0] * (0.6 + pace), 0.06);
      set(p.roll.gain, down ? voice.roll[1] * pace ** 0.8 * 1.5 : 0, 0.04);
      set(p.slideTone.frequency, voice.slide[0] * (0.9 + 0.25 * rub), 0.05);
      set(p.slideTone.Q, voice.slide[1], 0.05);
      set(p.slide.gain, voice.slide[2] * rub * Math.sqrt(voice.slide[1]) * 1.4, 0.04);
      set(p.wind.gain, 0.5 * pace ** 2, 0.1);
      set(p.rain.gain, raining ? 0.05 + 0.03 * pace : 0, 0.3);
      if (voice.stones && down && Math.random() < voice.stones * dt * (30 * pace + 40 * rub)) {
        burst(1800 + Math.random() * 3800, 7, 0.1 + Math.random() * 0.24, 0.035);
      }
      for (const e of car.events) {
        if (e.type === 'shift') burst(900, 1, 0.24, 0.05);
        else if (e.type === 'land') {
          burst(95, 0.9, 1.5 * e.force, 0.22, 'lowpass');
          burst(700, 0.8, 0.3 * e.force, 0.12);
        } else if (e.type === 'hit') {
          burst(160, 0.7, 2 * e.force, 0.3, 'lowpass');
          burst(1700, 1.2, 0.7 * e.force, 0.2);
        } else if (e.type === 'scrape') burst(1150, 1.5, 0.5 * e.force, 0.22);
      }
    }

    return {
      frame,
      get on() {
        return on;
      },
      set on(v) {
        on = !!v;
        if (on) start();
        if (!ctx) return;
        if (on && ctx.state === 'suspended') ctx.resume().catch(() => {});
        out.gain.setTargetAtTime(on ? 0.55 : 0, ctx.currentTime, 0.05);
      },
      hush() {
        if (ctx && out) out.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
      },
      wake() {
        if (ctx && on) {
          if (ctx.state === 'suspended') ctx.resume().catch(() => {});
          out.gain.setTargetAtTime(0.55, ctx.currentTime, 0.05);
        }
      },
      close() {
        on = false;
        if (ctx) ctx.close().catch(() => {});
        ctx = null;
      },
    };
  }

  Object.assign(Rally, { makeSound, VOICES });
})();
