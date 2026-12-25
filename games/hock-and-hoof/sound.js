// Hock and Hoof: hoofbeats on sand and a few small sounds, made on the spot with Web Audio.
(function () {
  'use strict';
  const H = (window.HockAndHoof = window.HockAndHoof || {});
  H.Sound = () => {
    let audio = null;
    let out = null;
    let hiss = null;
    const me = { on: false };
    function ready() {
      if (!me.on) return false;
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return false;
      if (!audio) {
        audio = new Context();
        out = audio.createDynamicsCompressor();
        out.connect(audio.destination);
        hiss = audio.createBuffer(1, audio.sampleRate / 2, audio.sampleRate);
        const d = hiss.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (audio.state === 'suspended') audio.resume();
      return true;
    }
    const noise = (at, len, freq, q, gain, pan) => {
      const s = audio.createBufferSource();
      s.buffer = hiss;
      const f = audio.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = q;
      const g = audio.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(gain, at + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, at + len);
      s.connect(f).connect(g).connect(pan || out);
      s.start(at, Math.random() * 0.2, len + 0.02);
    };
    const tone = (at, len, from, to, gain, type = 'sine', pan) => {
      const o = audio.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(from, at);
      o.frequency.exponentialRampToValueAtTime(to, at + len);
      const g = audio.createGain();
      g.gain.setValueAtTime(gain, at);
      g.gain.exponentialRampToValueAtTime(0.0001, at + len);
      o.connect(g).connect(pan || out);
      o.start(at);
      o.stop(at + len + 0.02);
    };
    /** One hoof coming down: a dull thud with a little sand in it. Hind feet are lower. */
    me.hoof = ({ leg, hard }) => {
      if (!ready()) return;
      const t = audio.currentTime;
      const k = 0.35 + 0.75 * hard;
      const low = (leg[0] === 'H' ? 86 : 104) * (0.95 + Math.random() * 0.1);
      let pan = null;
      if (audio.createStereoPanner) {
        pan = audio.createStereoPanner();
        pan.pan.value = leg[1] === 'L' ? -0.22 : 0.22;
        pan.connect(out);
      }
      tone(t, 0.1, low * 1.5, low * 0.6, 0.62 * k, 'sine', pan);
      noise(t, 0.07 + 0.05 * hard, 420 + 260 * hard, 0.8, 0.3 * k, pan);
      noise(t + 0.012, 0.09, 2400, 0.7, 0.035 * k, pan);
    };
    /** A mark: two soft notes, higher for a better one. */
    me.mark = (mark) => {
      if (!ready()) return;
      const t = audio.currentTime;
      const f = 330 * 2 ** (Math.round((mark - 5) * 1.2) / 12);
      tone(t, 0.35, f, f, 0.09, 'triangle');
      if (mark >= 7) tone(t + 0.11, 0.45, f * 1.5, f * 1.5, 0.08, 'triangle');
    };
    /** One rub of a brush on a coat. hard: 0 a soft brush, 1 a comb. */
    me.brush = (hard, speed) => {
      if (!ready()) return;
      const t = audio.currentTime;
      noise(t, 0.09 + 0.05 * Math.random(), (hard ? 900 : 2300) + 260 * Math.min(4, speed), 0.6, (hard ? 0.09 : 0.05) * Math.min(1, 0.4 + speed * 0.25));
    };
    /** A horse letting its breath go. */
    me.sigh = () => {
      if (!ready()) return;
      const t = audio.currentTime;
      noise(t, 0.55, 620, 0.5, 0.12);
      noise(t + 0.12, 0.5, 260, 0.8, 0.1);
    };
    /** Her own step in the grass. */
    me.step = () => ready() && noise(audio.currentTime, 0.16, 1500, 0.5, 0.045);
    /** A snort: breath in bursts. */
    me.snort = () => {
      if (!ready()) return;
      const t = audio.currentTime;
      for (let i = 0; i < 7; i++) noise(t + i * 0.045, 0.06, 760 - i * 40, 0.8, 0.2 - i * 0.02);
    };
    /** Something in the hedge. */
    me.rustle = () => {
      if (!ready()) return;
      const t = audio.currentTime;
      for (let i = 0; i < 9; i++) noise(t + i * 0.07 + Math.random() * 0.05, 0.05 + Math.random() * 0.06, 2600 + Math.random() * 1800, 0.9, 0.09);
    };
    /** A mare calling, some way off: a high shake that falls. */
    me.call = () => {
      if (!ready()) return;
      const t = audio.currentTime;
      for (let i = 0; i < 13; i++) {
        const f = (900 - i * 38) * (i % 2 ? 1 : 1.14);
        tone(t + i * 0.075, 0.1, f, f * 0.94, 0.055 * (1 - i / 16), 'sawtooth');
      }
    };
    /** Landing after a fence: heavier than a stride. */
    me.land = () => {
      if (!ready()) return;
      const t = audio.currentTime;
      tone(t, 0.16, 120, 48, 0.8);
      noise(t, 0.16, 380, 0.7, 0.34);
    };
    /** A pole coming down: wood on wood, then on sand. */
    me.pole = () => {
      if (!ready()) return;
      const t = audio.currentTime;
      for (const [at, f, g] of [[0, 640, 0.5], [0.07, 520, 0.34], [0.42, 300, 0.4], [0.55, 330, 0.18]]) {
        tone(t + at, 0.09, f, f * 0.82, g * 0.35, 'triangle');
        noise(t + at, 0.06, f * 1.9, 3, g * 0.6);
      }
    };
    // ---------------------------------------------------------------- the band, for riding to music
    let band = null; // what everything the band plays goes through
    /** The clock the band plays by, or null if there is no sound. */
    me.now = () => (ready() && audio.state === 'running' ? audio.currentTime : null);
    /** Stop the band at once: what it was going to play is dropped. */
    me.hush = () => {
      if (!band) return;
      const old = band;
      old.gain.setTargetAtTime(0, audio.currentTime, 0.04);
      setTimeout(() => old.disconnect(), 300);
      band = null;
    };
    // wave: [kind, times the pitch, loudness, cents off]. on: seconds to come in. fade: how it goes on: 1 held, 0 plucked
    const VOICE = {
      bass: { wave: [['triangle', 1, 0.8, 0], ['triangle', 2, 0.8, 0], ['sawtooth', 2, 0.18, 0]], gain: 0.085, low: 900, on: 0.012, fade: 0.25 },
      chord: { wave: [['sawtooth', 1, 0.5, -5], ['sawtooth', 1, 0.5, 6]], gain: 0.046, low: 1500, on: 0.018, fade: 0.55 },
      tune: { wave: [['sawtooth', 1, 0.34, 0], ['triangle', 1, 0.8, 3]], gain: 0.15, low: 3600, on: 0.03, fade: 0.8, shake: 5.6 },
      second: { wave: [['sawtooth', 1, 0.3, -4], ['triangle', 1, 0.7, 0]], gain: 0.075, low: 2600, on: 0.035, fade: 0.8, shake: 5.1 },
      bell: { wave: [['sine', 1, 1, 0], ['sine', 2.76, 0.28, 0]], gain: 0.042, low: 9000, on: 0.003, fade: 0, ring: 0.7 },
      tick: { wave: [['triangle', 1, 1, 0]], gain: 0.16, low: 5000, on: 0.002, fade: 0, ring: 0.07 },
    };
    /** One note. at: on the band's clock. long: seconds. */
    me.play = (voice, midi, at, long, loud = 1) => {
      if (!ready()) return;
      if (!band) {
        band = audio.createGain();
        band.gain.value = 0.9;
        band.connect(out);
      }
      const v = VOICE[voice];
      const t = Math.max(at, audio.currentTime);
      const f = 440 * 2 ** ((midi - 69) / 12);
      const g = audio.createGain();
      const top = v.gain * loud;
      const end = t + (v.ring || long);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(top, t + v.on);
      if (v.ring) g.gain.exponentialRampToValueAtTime(0.0001, end);
      else {
        g.gain.exponentialRampToValueAtTime(Math.max(0.0002, top * (0.25 + 0.75 * v.fade)), Math.max(t + v.on + 0.01, end - 0.05));
        g.gain.linearRampToValueAtTime(0.0001, end + 0.05);
      }
      const soft = audio.createBiquadFilter();
      soft.type = 'lowpass';
      soft.frequency.value = v.low;
      soft.connect(g).connect(band);
      let shake = null;
      if (v.shake && long > 0.4) {
        // a held note begins to sing after a moment
        shake = audio.createOscillator();
        shake.frequency.value = v.shake;
        const deep = audio.createGain();
        deep.gain.setValueAtTime(0, t + 0.15);
        deep.gain.linearRampToValueAtTime(9, t + 0.4);
        shake.connect(deep);
        shake.to = deep;
        shake.start(t);
        shake.stop(end + 0.08);
      }
      for (const [kind, times, part, off] of v.wave) {
        const o = audio.createOscillator();
        o.type = kind;
        o.frequency.value = f * times;
        o.detune.value = off;
        if (shake) shake.to.connect(o.detune);
        const p = audio.createGain();
        p.gain.value = part;
        o.connect(p).connect(soft);
        o.start(t);
        o.stop(end + 0.08);
      }
    };
    /** A key pressed on the beat: a bell that fits the chord. */
    me.bell = (midi, q) => ready() && me.play('bell', midi, audio.currentTime, 0.6, 2.2 * q);
    /** And one that was not. */
    me.dull = () => ready() && tone(audio.currentTime, 0.12, 150, 110, 0.12, 'triangle');
    me.close = () => audio && audio.close();
    return me;
  };
})();
