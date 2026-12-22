// Boomtown's sounds, made on the spot with Web Audio, so there are no files to load.
(function (WG) {
  'use strict';
  const B = (WG.boomtown = WG.boomtown || {});

  /** sound.play(kind, volume, step): boom | hit | hiss | rush | tick. step raises the pitch of a hit, one for each firing. */
  B.createSound = () => {
    let audio = null;
    let on = false;

    function play(kind, volume = 1, step = 0) {
      if (!on) return;
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      audio = audio || new Context();
      if (audio.state === 'suspended') audio.resume();
      const now = audio.currentTime;
      const out = audio.createGain();
      out.gain.value = volume * 0.8;
      out.connect(audio.destination);

      const noise = (length, from, to, gain) => {
        const buffer = audio.createBuffer(1, audio.sampleRate * length, audio.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2);
        const source = audio.createBufferSource();
        source.buffer = buffer;
        const filter = audio.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(from, now);
        filter.frequency.exponentialRampToValueAtTime(to, now + length);
        const level = audio.createGain();
        level.gain.value = gain;
        source.connect(filter).connect(level).connect(out);
        source.start(now);
      };
      const tone = (length, from, to, gain, type = 'sine') => {
        const osc = audio.createOscillator();
        const level = audio.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(from, now);
        osc.frequency.exponentialRampToValueAtTime(to, now + length);
        level.gain.setValueAtTime(gain, now);
        level.gain.exponentialRampToValueAtTime(0.001, now + length);
        osc.connect(level).connect(out);
        osc.start(now);
        osc.stop(now + length);
      };

      if (kind === 'boom') {
        tone(1.1, 130, 26, 1);
        noise(1.7, 5200, 90, 0.9);
      } else if (kind === 'hit') {
        const up = Math.pow(2, Math.min(step, 24) / 12);
        tone(0.2, 210, 60, 0.8);
        noise(0.16, 3000, 400, 0.5);
        if (step) tone(0.16, 262 * up, 262 * up, 0.16, 'triangle');
      } else if (kind === 'hiss') noise(1, 3000, 9000, 0.25);
      else if (kind === 'rush') noise(1.4, 500, 1500, 0.6);
      else tone(0.07, 520, 380, 0.25, 'triangle');
    }

    return {
      play,
      set on(value) {
        on = value;
      },
      get on() {
        return on;
      },
      close() {
        on = false;
        if (audio) audio.close();
        audio = null;
      },
    };
  };
})(window.WorkGames);
