// Blackseam sound: every effect and the music loop are synthesised with Web Audio, so there are no audio files.
// The AudioContext is only created from a click (browsers refuse earlier), and sounds are positional: quieter
// with distance and panned towards where they came from.
(function (WG) {
  'use strict';
  const BS = (WG.blackseam = WG.blackseam || {});

  BS.makeAudio = function makeAudio() {
    let ac = null;
    let master = null;
    let sfx = null;
    let mus = null;
    let noise = null;
    let enabled = true;
    let active = 0;
    let musicTimer = 0;
    let musicStep = 0;
    let nextNote = 0;
    let track = null;
    const listener = { x: 0, y: 0, angle: 0 };

    function init() {
      if (ac) return true;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ac = new AC();
      const comp = ac.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      master = ac.createGain();
      master.gain.value = 0.7;
      sfx = ac.createGain();
      sfx.gain.value = 0.9;
      mus = ac.createGain();
      mus.gain.value = 0.32;
      sfx.connect(master);
      mus.connect(master);
      master.connect(comp);
      comp.connect(ac.destination);
      noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      return true;
    }

    // ---------------------------------------------------------------- building blocks
    function envelope(g, t, attack, dur, peak) {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + attack + dur);
    }
    /** A burst of filtered noise. */
    function hiss(out, t, { dur = 0.15, from = 2000, to = 400, type = 'lowpass', q = 1, gain = 0.5, attack = 0.004 }) {
      const src = ac.createBufferSource();
      src.buffer = noise;
      const f = ac.createBiquadFilter();
      f.type = type;
      f.Q.value = q;
      f.frequency.setValueAtTime(from, t);
      f.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
      const g = ac.createGain();
      envelope(g, t, attack, dur, gain);
      src.connect(f).connect(g).connect(out);
      src.start(t, Math.random() * 1.5);
      src.stop(t + attack + dur + 0.05);
    }
    /** A pitched tone that glides from one frequency to another. */
    function tone(out, t, { type = 'sine', from = 200, to = 100, dur = 0.15, gain = 0.4, attack = 0.004, lp = 0, detune = 0 }) {
      const o = ac.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(from, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(10, to), t + attack + dur);
      o.detune.value = detune;
      const g = ac.createGain();
      envelope(g, t, attack, dur, gain);
      if (lp) {
        const f = ac.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = lp;
        o.connect(f).connect(g);
      } else o.connect(g);
      g.connect(out);
      o.start(t);
      o.stop(t + attack + dur + 0.05);
    }
    const note = (semi, base = 65.41) => base * 2 ** (semi / 12);

    // ---------------------------------------------------------------- the effects
    // Per monster: [pitch, grit]. A family of voices built from the same few sounds.
    const VOICE = {
      hollowed: { f: 95, rough: 0.9, len: 0.5 },
      foreman: { f: 150, rough: 0.5, len: 0.28 },
      slagger: { f: 120, rough: 1, len: 0.45 },
      rockjaw: { f: 70, rough: 1, len: 0.6 },
      gloamer: { f: 320, rough: 0.2, len: 0.7 },
      motherlode: { f: 45, rough: 1, len: 1.4 },
    };
    const FX = {
      pistol(o, t) {
        hiss(o, t, { dur: 0.13, from: 2400, to: 300, type: 'bandpass', q: 0.8, gain: 0.7 });
        tone(o, t, { from: 170, to: 45, dur: 0.12, gain: 0.7 });
      },
      spinner(o, t) {
        hiss(o, t, { dur: 0.08, from: 3000, to: 700, type: 'bandpass', q: 0.9, gain: 0.55 });
        tone(o, t, { type: 'square', from: 230, to: 80, dur: 0.07, gain: 0.25, lp: 900 });
      },
      scatter(o, t) {
        hiss(o, t, { dur: 0.42, from: 3600, to: 160, gain: 0.95 });
        tone(o, t, { from: 110, to: 32, dur: 0.32, gain: 0.9 });
        hiss(o, t + 0.5, { dur: 0.05, from: 1400, to: 900, type: 'bandpass', q: 3, gain: 0.35 });
        hiss(o, t + 0.64, { dur: 0.06, from: 1100, to: 700, type: 'bandpass', q: 3, gain: 0.4 });
      },
      thump(o, t) {
        hiss(o, t, { dur: 0.35, from: 900, to: 90, gain: 0.8 });
        tone(o, t, { from: 90, to: 38, dur: 0.3, gain: 0.8 });
        hiss(o, t + 0.05, { dur: 0.5, from: 500, to: 2200, type: 'bandpass', q: 1.5, gain: 0.18 });
      },
      sun(o, t) {
        tone(o, t, { type: 'sawtooth', from: 1500, to: 260, dur: 0.16, gain: 0.3, lp: 3000 });
        tone(o, t, { type: 'square', from: 760, to: 200, dur: 0.12, gain: 0.18, lp: 2000 });
        hiss(o, t, { dur: 0.1, from: 5000, to: 1500, type: 'highpass', gain: 0.2 });
      },
      boom(o, t) {
        hiss(o, t, { dur: 1.1, from: 1500, to: 50, gain: 1 });
        tone(o, t, { from: 80, to: 26, dur: 0.9, gain: 1 });
        hiss(o, t + 0.12, { dur: 0.6, from: 4000, to: 300, type: 'bandpass', q: 0.6, gain: 0.3 });
      },
      'pick-hit'(o, t) {
        hiss(o, t, { dur: 0.1, from: 900, to: 160, gain: 0.8 });
        tone(o, t, { from: 130, to: 55, dur: 0.1, gain: 0.8 });
      },
      'pick-wall'(o, t) {
        tone(o, t, { type: 'triangle', from: 1900, to: 1700, dur: 0.18, gain: 0.35 });
        tone(o, t, { type: 'triangle', from: 2900, to: 2600, dur: 0.1, gain: 0.2 });
        hiss(o, t, { dur: 0.05, from: 4000, to: 2000, type: 'highpass', gain: 0.3 });
      },
      'pick-miss'(o, t) {
        hiss(o, t, { dur: 0.16, from: 400, to: 1300, type: 'bandpass', q: 1.2, gain: 0.3 });
      },
      door(o, t, v) {
        const slow = v === 1 ? 1.35 : 1;
        hiss(o, t, { dur: 0.8 * slow, from: v === 1 ? 260 : 420, to: 120, gain: 0.55, attack: 0.08 });
        tone(o, t, { type: 'sawtooth', from: 52, to: 70, dur: 0.75 * slow, gain: 0.22, lp: 240, attack: 0.1 });
      },
      doorshut(o, t) {
        hiss(o, t, { dur: 0.18, from: 600, to: 80, gain: 0.7 });
        tone(o, t, { from: 70, to: 34, dur: 0.2, gain: 0.7 });
      },
      switch(o, t) {
        hiss(o, t, { dur: 0.04, from: 3000, to: 1500, type: 'bandpass', q: 2, gain: 0.5 });
        hiss(o, t + 0.12, { dur: 0.05, from: 2500, to: 900, type: 'bandpass', q: 2, gain: 0.5 });
        tone(o, t + 0.12, { from: 90, to: 50, dur: 0.3, gain: 0.5 });
      },
      locked(o, t) {
        tone(o, t, { type: 'square', from: 120, to: 110, dur: 0.14, gain: 0.25, lp: 700 });
        tone(o, t + 0.18, { type: 'square', from: 120, to: 105, dur: 0.14, gain: 0.25, lp: 700 });
      },
      pickup(o, t) {
        tone(o, t, { type: 'triangle', from: 660, to: 700, dur: 0.07, gain: 0.3 });
        tone(o, t + 0.07, { type: 'triangle', from: 990, to: 1000, dur: 0.12, gain: 0.3 });
      },
      'pickup-health'(o, t) {
        tone(o, t, { from: 520, to: 530, dur: 0.1, gain: 0.35 });
        tone(o, t + 0.09, { from: 780, to: 790, dur: 0.2, gain: 0.35 });
      },
      'pickup-armor'(o, t) {
        tone(o, t, { type: 'triangle', from: 330, to: 220, dur: 0.2, gain: 0.4 });
        hiss(o, t, { dur: 0.06, from: 3000, to: 1500, type: 'bandpass', q: 3, gain: 0.4 });
        tone(o, t + 0.1, { type: 'triangle', from: 495, to: 440, dur: 0.3, gain: 0.3 });
      },
      'pickup-key'(o, t) {
        for (const [f, g, d] of [[880, 0.35, 0.8], [1320, 0.22, 0.6], [1760, 0.12, 0.45]]) tone(o, t, { from: f, to: f * 0.998, dur: d, gain: g });
      },
      'pickup-weapon'(o, t) {
        [392, 523, 659, 784].forEach((f, i) => tone(o, t + i * 0.07, { type: 'square', from: f, to: f, dur: 0.12, gain: 0.16, lp: 2400 }));
      },
      secret(o, t) {
        [523, 659, 784, 1047].forEach((f, i) => tone(o, t + i * 0.1, { from: f, to: f, dur: 0.5, gain: 0.2 }));
      },
      burn(o, t) {
        hiss(o, t, { dur: 0.3, from: 3500, to: 1800, type: 'highpass', gain: 0.35 });
      },
      'player-pain'(o, t) {
        tone(o, t, { type: 'sawtooth', from: 170, to: 95, dur: 0.17, gain: 0.5, lp: 800 });
        hiss(o, t, { dur: 0.1, from: 800, to: 300, gain: 0.3 });
      },
      'player-die'(o, t) {
        tone(o, t, { type: 'sawtooth', from: 190, to: 40, dur: 0.9, gain: 0.5, lp: 700 });
        hiss(o, t, { dur: 0.6, from: 900, to: 90, gain: 0.45 });
      },
      'proj-hit'(o, t) {
        hiss(o, t, { dur: 0.16, from: 1800, to: 200, gain: 0.45 });
        tone(o, t, { from: 150, to: 60, dur: 0.12, gain: 0.35 });
      },
      gib(o, t) {
        hiss(o, t, { dur: 0.35, from: 900, to: 80, gain: 0.9 });
        tone(o, t, { from: 100, to: 35, dur: 0.25, gain: 0.8 });
      },
      'melee-hit'(o, t) {
        hiss(o, t, { dur: 0.1, from: 700, to: 150, gain: 0.5 });
      },
      jump(o, t) {
        hiss(o, t, { dur: 0.12, from: 500, to: 1300, type: 'bandpass', q: 1.2, gain: 0.16 });
        tone(o, t, { type: 'triangle', from: 120, to: 190, dur: 0.09, gain: 0.12 });
      },
      land(o, t) {
        hiss(o, t, { dur: 0.1, from: 420, to: 90, gain: 0.4 });
        tone(o, t, { from: 95, to: 42, dur: 0.1, gain: 0.35 });
      },
      climb(o, t) {
        hiss(o, t, { dur: 0.22, from: 1500, to: 500, type: 'bandpass', q: 1.5, gain: 0.22, attack: 0.05 });
        hiss(o, t + 0.13, { dur: 0.09, from: 700, to: 200, gain: 0.25 });
      },
      lift(o, t) {
        tone(o, t, { type: 'sawtooth', from: 46, to: 70, dur: 0.7, gain: 0.3, lp: 420, attack: 0.08 });
        hiss(o, t, { dur: 0.6, from: 900, to: 500, type: 'bandpass', q: 3, gain: 0.12, attack: 0.1 });
      },
      // the machines
      button(o, t, v = 0) {
        hiss(o, t, { dur: 0.04, from: 2600, to: 1100, type: 'bandpass', q: 2, gain: 0.5 });
        const f = 440 * [1, 1.189, 1.335, 1.498, 1.782][Math.min(4, v)]; // each right one in a row rings higher
        tone(o, t + 0.03, { from: f, to: f * 0.995, dur: 0.6, gain: 0.28 });
        tone(o, t + 0.03, { from: f * 2.76, to: f * 2.74, dur: 0.22, gain: 0.1 });
      },
      buzz(o, t) {
        for (const [k, f] of [[0, 98], [0.02, 104]]) tone(o, t + k, { type: 'square', from: f, to: f * 0.94, dur: 0.38, gain: 0.24, lp: 900 });
      },
      dial(o, t) {
        for (const k of [0, 0.05, 0.1]) hiss(o, t + k, { dur: 0.025, from: 3600, to: 2200, type: 'bandpass', q: 5, gain: 0.5 });
        tone(o, t + 0.1, { type: 'triangle', from: 260, to: 210, dur: 0.08, gain: 0.25 });
      },
      lever(o, t) {
        hiss(o, t, { dur: 0.14, from: 700, to: 1900, type: 'bandpass', q: 4, gain: 0.3 });
        hiss(o, t + 0.14, { dur: 0.06, from: 1800, to: 300, gain: 0.7 });
        tone(o, t + 0.14, { from: 120, to: 48, dur: 0.22, gain: 0.55 });
      },
      plunger(o, t) {
        hiss(o, t, { dur: 0.2, from: 1800, to: 500, type: 'bandpass', q: 2, gain: 0.35, attack: 0.05 });
        tone(o, t + 0.2, { from: 140, to: 60, dur: 0.1, gain: 0.6 });
        for (let k = 0; k < 4; k++) tone(o, t + 0.24 + k * 0.03, { type: 'square', from: 1800, to: 1300, dur: 0.02, gain: 0.08, lp: 4000 });
      },
      gong(o, t) {
        for (const [f, g, d] of [[196, 0.5, 1.6], [311, 0.24, 1.2], [523, 0.16, 0.8], [811, 0.09, 0.5]]) tone(o, t, { from: f, to: f * 0.99, dur: d, gain: g });
        hiss(o, t, { dur: 0.05, from: 5000, to: 2500, type: 'highpass', gain: 0.25 });
      },
      tick(o, t, v) {
        tone(o, t, { type: 'square', from: v ? 1500 : 1000, to: v ? 1450 : 960, dur: 0.03, gain: 0.16, lp: 3500 });
      },
      solved(o, t) {
        [294, 440, 587, 880].forEach((f, i) => tone(o, t + 0.12 + i * 0.09, { type: 'triangle', from: f, to: f, dur: 0.55, gain: 0.24 }));
      },
      note(o, t) {
        for (const k of [0, 0.07]) hiss(o, t + k, { dur: 0.08, from: 3000, to: 5200, type: 'bandpass', q: 1.4, gain: 0.2, attack: 0.02 });
      },
      plate(o, t) {
        tone(o, t, { from: 110, to: 58, dur: 0.16, gain: 0.55 });
        hiss(o, t, { dur: 0.1, from: 1500, to: 400, type: 'bandpass', q: 2, gain: 0.4 });
      },
      plateup(o, t) {
        tone(o, t, { from: 62, to: 105, dur: 0.12, gain: 0.35 });
      },
      gate(o, t) {
        for (let k = 0; k < 9; k++) hiss(o, t + k * 0.085, { dur: 0.05, from: 2100, to: 900, type: 'bandpass', q: 3, gain: 0.3 });
        tone(o, t, { type: 'sawtooth', from: 58, to: 82, dur: 0.75, gain: 0.24, lp: 300, attack: 0.05 });
      },
      rubble(o, t) {
        hiss(o, t, { dur: 0.9, from: 1200, to: 70, gain: 1 });
        for (let k = 0; k < 6; k++) hiss(o, t + 0.1 + k * 0.09 * (1 + k * 0.12), { dur: 0.07, from: 900 + k * 130, to: 200, gain: 0.45 });
      },
      drain(o, t) {
        hiss(o, t, { dur: 1.6, from: 320, to: 1100, type: 'bandpass', q: 2.4, gain: 0.5, attack: 0.2 });
        for (let k = 0; k < 6; k++) tone(o, t + 0.2 + k * 0.21, { from: 120 + k * 22, to: 210 + k * 30, dur: 0.12, gain: 0.2 });
      },
      stamp(o, t) {
        tone(o, t, { from: 74, to: 26, dur: 0.34, gain: 1 });
        hiss(o, t, { dur: 0.16, from: 1700, to: 140, gain: 0.8 });
        tone(o, t, { type: 'triangle', from: 640, to: 590, dur: 0.24, gain: 0.12 });
      },
      vent(o, t) {
        hiss(o, t, { dur: 0.8, from: 260, to: 1500, type: 'bandpass', q: 0.9, gain: 0.5, attack: 0.09 });
        tone(o, t, { type: 'sawtooth', from: 70, to: 130, dur: 0.6, gain: 0.14, lp: 420, attack: 0.06 });
      },
      roll(o, t) {
        hiss(o, t, { dur: 0.34, from: 300, to: 200, gain: 0.45, attack: 0.05 });
        for (const k of [0, 0.13]) hiss(o, t + k, { dur: 0.03, from: 1700, to: 900, type: 'bandpass', q: 3, gain: 0.3 });
      },
      chain(o, t) {
        for (let k = 0; k < 7; k++) hiss(o, t + k * 0.045, { dur: 0.035, from: 4200, to: 2400, type: 'bandpass', q: 6, gain: 0.5 });
        tone(o, t, { from: 420, to: 60, dur: 0.6, gain: 0.25 });
      },
      // the per-monster voices
      see(o, t, v) {
        const m = VOICE[v] || VOICE.hollowed;
        tone(o, t, { type: 'sawtooth', from: m.f * 1.15, to: m.f * 0.7, dur: m.len, gain: 0.4, lp: 600 + m.rough * 500, attack: 0.03 });
        if (m.rough > 0.4) hiss(o, t, { dur: m.len * 0.8, from: 1200, to: 200, gain: 0.25 * m.rough });
      },
      pain(o, t, v) {
        const m = VOICE[v] || VOICE.hollowed;
        tone(o, t, { type: 'sawtooth', from: m.f * 1.7, to: m.f * 1.1, dur: m.len * 0.4, gain: 0.35, lp: 1400 });
      },
      die(o, t, v) {
        const m = VOICE[v] || VOICE.hollowed;
        tone(o, t, { type: 'sawtooth', from: m.f * 1.4, to: m.f * 0.35, dur: m.len * 1.3, gain: 0.45, lp: 900, attack: 0.02 });
        hiss(o, t, { dur: m.len, from: 1000, to: 80, gain: 0.3 * m.rough });
      },
      wind(o, t, v) {
        if (v === 'foreman') return;
        const m = VOICE[v] || VOICE.hollowed;
        tone(o, t, { type: 'sawtooth', from: m.f * 1.3, to: m.f * 1.0, dur: 0.14, gain: 0.18, lp: 700 });
      },
      melee(o, t) {
        hiss(o, t, { dur: 0.14, from: 500, to: 1400, type: 'bandpass', q: 1, gain: 0.3 });
      },
      shoot(o, t, v) {
        if (v === 'foreman') {
          hiss(o, t, { dur: 0.16, from: 2000, to: 250, type: 'bandpass', q: 0.7, gain: 0.6 });
          tone(o, t, { from: 130, to: 50, dur: 0.13, gain: 0.55 });
        } else if (v === 'gloamer') {
          tone(o, t, { from: 520, to: 200, dur: 0.22, gain: 0.35 });
          hiss(o, t, { dur: 0.2, from: 4000, to: 800, type: 'highpass', gain: 0.15 });
        } else if (v === 'motherlode') {
          hiss(o, t, { dur: 0.5, from: 900, to: 90, gain: 0.8 });
          tone(o, t, { from: 70, to: 28, dur: 0.45, gain: 0.8 });
        } else {
          hiss(o, t, { dur: 0.25, from: 700, to: 180, gain: 0.5 });
          tone(o, t, { type: 'square', from: 210, to: 90, dur: 0.18, gain: 0.2, lp: 600 });
        }
      },
    };

    // ---------------------------------------------------------------- positional playback
    function play(name, x, y, v) {
      if (!ac || !enabled || ac.state !== 'running') return;
      const fn = FX[name];
      if (!fn || active > 26) return;
      let gain = 1;
      let pan = 0;
      if (x != null) {
        const dx = x - listener.x;
        const dy = y - listener.y;
        const d = Math.hypot(dx, dy);
        gain = 1 / (1 + Math.max(0, d - 1.5) * 0.28);
        if (gain < 0.04) return;
        const rel = Math.atan2(dy, dx) - listener.angle;
        pan = Math.sin(rel) * Math.min(1, d / 2) * 0.85;
      }
      const g = ac.createGain();
      g.gain.value = gain;
      let out = g;
      if (ac.createStereoPanner) {
        const sp = ac.createStereoPanner();
        sp.pan.value = pan;
        g.connect(sp);
        sp.connect(sfx);
        out = g;
      } else g.connect(sfx);
      active++;
      setTimeout(() => active--, 900);
      try {
        fn(out, ac.currentTime + 0.001, v);
      } catch (e) {
        // a synth hiccup must never break the game
      }
    }

    // ---------------------------------------------------------------- music: a slow industrial loop, 14 steps (7/8 twice) of eighth notes
    const TRACKS = [ // one for each level
      { bpm: 104, root: 0, bass: [0, -1, 0, 0, -1, 3, -1, 0, -1, 0, 6, -1, 5, 3], kick: [0, 3, 7, 10], clank: [2, 9, 12], pad: [0, 7] },
      { bpm: 112, root: 2, bass: [0, 0, -1, 7, -1, 0, 5, -1, 0, -1, 3, 3, -1, 6], kick: [0, 2, 7, 9], clank: [4, 11, 13], pad: [0, 6] },
      // Upcast: thin and high, more wind than drum
      { bpm: 92, root: 5, bass: [0, -1, -1, 7, -1, -1, 10, -1, 0, -1, 5, -1, 3, -1], kick: [0, 7], clank: [5, 12], pad: [0, 7, 12] },
      { bpm: 100, root: -2, bass: [0, -1, 0, -1, 1, -1, 0, 0, -1, 6, -1, 5, -1, 1], kick: [0, 5, 7, 12], clank: [3, 10], pad: [1, 8] },
      // Stamp Mill: the machines keep the beat
      { bpm: 126, root: 0, bass: [0, 0, -1, 0, 0, -1, 3, 0, 0, -1, 0, 5, 3, -1], kick: [0, 3, 5, 7, 10, 12], clank: [2, 4, 9, 11], pad: [0, 3] },
      // Tally House: a clock that never got wound down
      { bpm: 84, root: 3, bass: [0, -1, -1, -1, 6, -1, -1, 0, -1, -1, 1, -1, -1, -1], kick: [0], clank: [0, 2, 4, 6, 8, 10, 12], pad: [0, 6, 13] },
      { bpm: 110, root: 1, bass: [0, -1, 0, 1, -1, 0, -1, 0, -1, 0, 8, -1, 7, -1], kick: [0, 2, 7, 11], clank: [5, 9], pad: [0, 8] },
      { bpm: 118, root: 6, bass: [0, 0, 1, -1, 0, 0, -1, 0, 3, -1, 0, 6, 5, -1], kick: [0, 2, 4, 7, 9, 11], clank: [6, 13], pad: [0, 1] },
    ];
    function scheduleStep(i, t, tr) {
      const s = i % 14;
      const semi = tr.bass[s];
      const base = 65.41 * 2 ** (tr.root / 12);
      if (semi >= 0) {
        const f = note(semi, base);
        const o = ac.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        const lp = ac.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(900, t);
        lp.frequency.exponentialRampToValueAtTime(180, t + 0.22);
        const g = ac.createGain();
        envelope(g, t, 0.01, 0.2, 0.5);
        o.connect(lp).connect(g).connect(mus);
        o.start(t);
        o.stop(t + 0.3);
        const o2 = ac.createOscillator();
        o2.type = 'square';
        o2.frequency.value = f / 2;
        const g2 = ac.createGain();
        envelope(g2, t, 0.01, 0.2, 0.25);
        o2.connect(g2).connect(mus);
        o2.start(t);
        o2.stop(t + 0.3);
      }
      if (tr.kick.includes(s)) {
        tone(mus, t, { from: 130, to: 38, dur: 0.18, gain: 0.9 });
        hiss(mus, t, { dur: 0.04, from: 1500, to: 400, gain: 0.3 });
      }
      if (tr.clank.includes(s)) {
        tone(mus, t, { type: 'triangle', from: 740, to: 700, dur: 0.1, gain: 0.18 });
        hiss(mus, t, { dur: 0.12, from: 3400, to: 1800, type: 'bandpass', q: 5, gain: 0.35 });
      }
      if (s % 2 === 1) hiss(mus, t, { dur: 0.03, from: 6000, to: 5000, type: 'highpass', gain: 0.08 });
      if (s === 0 || s === 7) {
        for (const p of tr.pad) {
          const o = ac.createOscillator();
          o.type = 'sawtooth';
          o.frequency.value = note(p + 24, base);
          o.detune.value = (s === 0 ? 7 : -7) + p;
          const lp = ac.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.value = 500;
          const g = ac.createGain();
          const dur = (60 / tr.bpm / 2) * 6.6;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(0.06, t + dur * 0.35);
          g.gain.linearRampToValueAtTime(0.0001, t + dur);
          o.connect(lp).connect(g).connect(mus);
          o.start(t);
          o.stop(t + dur + 0.05);
        }
      }
    }
    function pump() {
      if (!ac || !track || ac.state !== 'running') return;
      const stepLen = 60 / track.bpm / 2;
      while (nextNote < ac.currentTime + 0.3) {
        scheduleStep(musicStep++, Math.max(nextNote, ac.currentTime), track);
        nextNote += stepLen;
      }
    }

    return {
      /** Must be called from a click or key press. */
      start() {
        if (!init()) return false;
        if (ac.state === 'suspended') ac.resume();
        return true;
      },
      get ready() {
        return !!ac;
      },
      /** Is there a sound by this name? For the tests. */
      has: (name) => name in FX,
      tracks: TRACKS.length,
      get context() {
        return ac;
      },
      setEnabled(on) {
        enabled = on;
        if (master) master.gain.setTargetAtTime(on ? 0.7 : 0, ac.currentTime, 0.02);
      },
      get enabled() {
        return enabled;
      },
      setListener(x, y, angle) {
        listener.x = x;
        listener.y = y;
        listener.angle = angle;
      },
      play,
      music(index) {
        if (!ac) return;
        track = TRACKS[index % TRACKS.length];
        musicStep = 0;
        nextNote = ac.currentTime + 0.1;
        clearInterval(musicTimer);
        musicTimer = setInterval(pump, 90);
      },
      stopMusic() {
        clearInterval(musicTimer);
        track = null;
      },
      suspend() {
        clearInterval(musicTimer);
        if (ac && ac.state === 'running') ac.suspend();
      },
      resume() {
        if (!ac) return;
        ac.resume();
        if (track) {
          nextNote = ac.currentTime + 0.1;
          clearInterval(musicTimer);
          musicTimer = setInterval(pump, 90);
        }
      },
      close() {
        clearInterval(musicTimer);
        track = null;
        if (ac) {
          const c = ac;
          ac = null;
          c.close().catch(() => {});
        }
      },
    };
  };
})(window.WorkGames);
