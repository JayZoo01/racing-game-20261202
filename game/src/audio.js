// Golden Hour Grand Prix — WebAudio-synthesised sounds only (no files).
// Original code, written from scratch. Import-safe in node: no top-level
// window/document access; every method is a no-op until ensure() succeeds.

export const audio = {
  muted: false,
  _ctx: null,
  _master: null,
  _engineOsc: null,
  _engineGain: null,
  _skidSrc: null,
  _skidGain: null,
  _skidFilter: null,

  ensure() {
    try {
      if (this._ctx) {
        if (this._ctx.state === 'suspended') void this._ctx.resume();
        return true;
      }
      const AC =
        typeof window !== 'undefined'
          ? window.AudioContext || window.webkitAudioContext
          : null;
      if (!AC) return false;
      const ctx = new AC();
      this._ctx = ctx;
      this._master = ctx.createGain();
      this._master.gain.value = this.muted ? 0 : 0.8;
      this._master.connect(ctx.destination);

      // Engine: sawtooth oscillator whose pitch follows speed, with a
      // slow vibrato LFO for a less flat tone.
      this._engineOsc = ctx.createOscillator();
      this._engineOsc.type = 'sawtooth';
      this._engineOsc.frequency.value = 50;
      this._engineGain = ctx.createGain();
      this._engineGain.gain.value = 0.0;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 6;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 3;
      lfo.connect(lfoGain);
      lfoGain.connect(this._engineOsc.frequency);
      this._engineOsc.connect(this._engineGain);
      this._engineGain.connect(this._master);
      this._engineOsc.start();
      lfo.start();

      // Skid: looped noise buffer through a bandpass, gain tied to drifting.
      const len = ctx.sampleRate;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this._skidSrc = ctx.createBufferSource();
      this._skidSrc.buffer = buf;
      this._skidSrc.loop = true;
      this._skidFilter = ctx.createBiquadFilter();
      this._skidFilter.type = 'bandpass';
      this._skidFilter.frequency.value = 900;
      this._skidFilter.Q.value = 0.8;
      this._skidGain = ctx.createGain();
      this._skidGain.gain.value = 0;
      this._skidSrc.connect(this._skidFilter);
      this._skidFilter.connect(this._skidGain);
      this._skidGain.connect(this._master);
      this._skidSrc.start();

      if (ctx.state === 'suspended') void ctx.resume();
      return true;
    } catch (e) {
      return false;
    }
  },

  _noiseBuffer(seconds) {
    const ctx = this._ctx;
    const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  },

  setEngine(norm, drifting) {
    if (!this._ctx || !this._engineOsc) return;
    try {
      const n = Math.max(0, Math.min(1, norm || 0));
      const t = this._ctx.currentTime;
      this._engineOsc.frequency.setTargetAtTime(50 + n * 140, t, 0.05);
      this._engineGain.gain.setTargetAtTime(
        n > 0.02 ? 0.04 + n * 0.05 : 0,
        t,
        0.08,
      );
      if (this._skidGain) {
        this._skidGain.gain.setTargetAtTime(drifting ? 0.09 : 0, t, 0.05);
      }
    } catch (e) {
      /* no-op */
    }
  },

  beep(final) {
    if (!this._ctx || !this._master) return;
    try {
      const ctx = this._ctx;
      const notes = final ? [1320, 1320] : [880];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const t0 = ctx.currentTime + i * 0.12;
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(0.25, t0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11);
        osc.connect(g);
        g.connect(this._master);
        osc.start(t0);
        osc.stop(t0 + 0.13);
      });
    } catch (e) {
      /* no-op */
    }
  },

  boostWhoosh() {
    if (!this._ctx || !this._master) return;
    try {
      const ctx = this._ctx;
      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuffer(0.5);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.2;
      const t = ctx.currentTime;
      filter.frequency.setValueAtTime(400, t);
      filter.frequency.exponentialRampToValueAtTime(2400, t + 0.4);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.3, t + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      src.connect(filter);
      filter.connect(g);
      g.connect(this._master);
      src.start(t);
      src.stop(t + 0.55);
    } catch (e) {
      /* no-op */
    }
  },

  jingle() {
    if (!this._ctx || !this._master) return;
    try {
      const ctx = this._ctx;
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        const t0 = ctx.currentTime + i * 0.13;
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(0.22, t0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.3);
        osc.connect(g);
        g.connect(this._master);
        osc.start(t0);
        osc.stop(t0 + 0.32);
      });
    } catch (e) {
      /* no-op */
    }
  },

  toggleMute() {
    this.muted = !this.muted;
    if (this._master && this._ctx) {
      try {
        this._master.gain.setTargetAtTime(
          this.muted ? 0 : 0.8,
          this._ctx.currentTime,
          0.02,
        );
      } catch (e) {
        /* no-op */
      }
    }
    return this.muted;
  },
};
