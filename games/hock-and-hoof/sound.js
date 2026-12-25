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
    me.close = () => audio && audio.close();
    return me;
  };
})();
