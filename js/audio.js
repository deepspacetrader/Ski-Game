// Procedural Web Audio sound engine (zero external assets)
export class SkiAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.started = false;
    this.windGain = null;
    this.windFilter = null;
    this.carveGain = null;
    this.carveFilter = null;
  }

  unlock() {
    if (this.muted) return;
    try {
      if (!this.started) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this._initLoops();
        this.started = true;
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume();
      }
    } catch (_) {
      // ignore audio restrictions
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx && this.windGain && this.carveGain) {
      const t = this.ctx.currentTime;
      if (this.muted) {
        this.windGain.gain.setTargetAtTime(0, t, 0.05);
        this.carveGain.gain.setTargetAtTime(0, t, 0.05);
      }
    }
    return this.muted;
  }

  _makeNoiseBuffer(seconds = 2) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  _initLoops() {
    const noiseBuf = this._makeNoiseBuffer(2);

    // Wind rush
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 260;
    this.windFilter.Q.value = 0.8;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    windSrc.connect(this.windFilter).connect(this.windGain).connect(this.ctx.destination);
    windSrc.start();

    // Snow carving hiss
    const carveSrc = this.ctx.createBufferSource();
    carveSrc.buffer = noiseBuf;
    carveSrc.loop = true;
    this.carveFilter = this.ctx.createBiquadFilter();
    this.carveFilter.type = 'highpass';
    this.carveFilter.frequency.value = 1400;
    this.carveGain = this.ctx.createGain();
    this.carveGain.gain.value = 0;
    carveSrc.connect(this.carveFilter).connect(this.carveGain).connect(this.ctx.destination);
    carveSrc.start();
  }

  updateContinuous(speed, carveAmount, grounded) {
    if (!this.started || !this.ctx || this.muted) return;
    if (this.ctx.state === 'suspended') return;
    const t = this.ctx.currentTime;
    const spNorm = Math.min(1, speed / 34);
    const windVol = spNorm * spNorm * 0.14;
    this.windGain.gain.setTargetAtTime(windVol, t, 0.08);
    this.windFilter.frequency.setTargetAtTime(220 + spNorm * 900, t, 0.08);

    const carveVol = grounded ? Math.min(0.18, (spNorm * 0.04 + Math.min(1, carveAmount / 18) * 0.14) * (speed > 2 ? 1 : 0)) : 0;
    this.carveGain.gain.setTargetAtTime(carveVol, t, 0.05);
    this.carveFilter.frequency.setTargetAtTime(1100 + spNorm * 1400, t, 0.05);
  }

  playTone(freq, dur = 0.14, type = 'sine', vol = 0.14, delay = 0) {
    if (!this.started || !this.ctx || this.muted) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  playJump() { this.playTone(220, 0.12, 'triangle', 0.10); }
  playLand() { this.playTone(110, 0.14, 'sine', 0.16); }
  playStart() {
    this.playTone(523.25, 0.12, 'triangle', 0.14, 0);
    this.playTone(659.25, 0.12, 'triangle', 0.14, 0.1);
    this.playTone(783.99, 0.22, 'triangle', 0.16, 0.2);
  }
  playGateClear() {
    this.playTone(740, 0.10, 'sine', 0.11, 0);
    this.playTone(988, 0.12, 'sine', 0.11, 0.06);
  }
  playGateMiss() {
    this.playTone(190, 0.18, 'sawtooth', 0.09, 0);
    this.playTone(145, 0.22, 'sawtooth', 0.09, 0.10);
  }
  playFinish() {
    this.playTone(523.25, 0.14, 'triangle', 0.15, 0);
    this.playTone(659.25, 0.14, 'triangle', 0.15, 0.11);
    this.playTone(783.99, 0.14, 'triangle', 0.15, 0.22);
    this.playTone(1046.5, 0.35, 'triangle', 0.18, 0.33);
  }
  playCrash() { this.playTone(85, 0.28, 'sawtooth', 0.18); }
  playTrick() {
    this.playTone(660, 0.10, 'sine', 0.12, 0);
    this.playTone(880, 0.15, 'sine', 0.13, 0.07);
  }
}
