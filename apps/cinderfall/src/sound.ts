// All the game's sound, made in code (no audio files): short bursts of
// filtered noise for steps, cloth and swings, struck-metal partials for
// armour and blades, and a low wind underneath.

export type Material = 'metal' | 'wood';

export class Sound {
  private out: GainNode;
  private noise: AudioBuffer;
  private muted = false;

  constructor(readonly ctx: BaseAudioContext) {
    const n = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    // Many sounds can land together: a limiter keeps the sum from clipping.
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -12;
    lim.ratio.value = 12;
    lim.attack.value = 0.002;
    lim.release.value = 0.15;
    this.out = ctx.createGain();
    this.out.gain.value = 0.8;
    this.out.connect(lim).connect(ctx.destination);
  }

  get isMuted() {
    return this.muted;
  }
  setMuted(m: boolean) {
    this.muted = m;
    this.out.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.03);
  }

  /** A channel at this loudness and place (-1 left to 1 right). */
  private chan(gain: number, pan: number) {
    const g = this.ctx.createGain();
    g.gain.value = gain;
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p).connect(this.out);
    return g;
  }

  /** Up to `gain` over `a` seconds, then dying away over `d` (to a thirtieth, then out). */
  private shape(p: AudioParam, t: number, gain: number, a: number, d: number) {
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(gain, t + a);
    p.exponentialRampToValueAtTime(gain / 30, t + a + d);
    p.linearRampToValueAtTime(0, t + a + d * 1.25);
  }

  /** Filtered noise: rises over `a` seconds, dies away over `d`; the filter sweeps through `freqs`. */
  private hiss(to: AudioNode, type: BiquadFilterType, freqs: number[], q: number, gain: number, a: number, d: number, at = 0) {
    const t = this.ctx.currentTime + at;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freqs[0], t);
    freqs.slice(1).forEach((v, i) => f.frequency.exponentialRampToValueAtTime(v, t + ((a + d) * (i + 1)) / (freqs.length - 1)));
    const g = this.ctx.createGain();
    this.shape(g.gain, t, gain, a, d);
    src.connect(f).connect(g).connect(to);
    src.start(t, Math.random() * 1.5);
    src.stop(t + a + d * 1.25 + 0.02);
  }

  /** A tone sliding from f0 to f1, struck and dying away over `d`. */
  private tone(to: AudioNode, type: OscillatorType, f0: number, f1: number, gain: number, a: number, d: number, at = 0) {
    const t = this.ctx.currentTime + at;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + a + d);
    const g = this.ctx.createGain();
    this.shape(g.gain, t, gain, a, d);
    o.connect(g).connect(to);
    o.start(t);
    o.stop(t + a + d * 1.25 + 0.02);
  }

  /** Struck metal: partials that do not line up, the high ones dying first. */
  private clang(to: AudioNode, base: number, gain: number, ring: number, at = 0) {
    [1, 1.51, 2.32, 3.17, 4.6].forEach((m, i) => {
      const f = base * m * (0.98 + Math.random() * 0.04);
      this.tone(to, 'sine', f, f * 0.995, gain / (i + 1.3), 0.002, ring / (1 + i * 0.6), at);
    });
  }

  /** The wind over the plain: runs for as long as the game does. */
  wind() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.playbackRate.value = 0.7;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 380;
    const g = this.ctx.createGain();
    g.gain.value = 0.075;
    // Two slow swells that never line up, so the gusts do not repeat.
    for (const [rate, depth, param] of [[0.07, 0.035, g.gain], [0.113, 170, f.frequency]] as const) {
      const o = this.ctx.createOscillator();
      o.frequency.value = rate;
      const k = this.ctx.createGain();
      k.gain.value = depth;
      o.connect(k).connect(param);
      o.start();
    }
    src.connect(f).connect(g).connect(this.out);
    src.start();
  }

  step(gain: number, pan = 0, run = false) {
    const c = this.chan(gain * 2.6, pan);
    this.hiss(c, 'lowpass', [run ? 420 : 340, 140], 0.8, 2.2, 0.004, run ? 0.12 : 0.1);
    this.hiss(c, 'bandpass', [1500 + Math.random() * 700], 1.2, 0.4, 0.004, 0.07, 0.01);
    // Plates knocking together, not on every step.
    if (Math.random() < 0.6) this.clang(c, 1900 + Math.random() * 900, 0.035, 0.07, 0.02);
  }

  swing(heavy: boolean, gain = 1, pan = 0) {
    const c = this.chan(gain, pan);
    const f = heavy ? [260, 900, 300] : [420, 1500, 500];
    this.hiss(c, 'bandpass', f, 1.4, heavy ? 1.6 : 1.1, 0.09, heavy ? 0.24 : 0.16);
  }

  /** A blade landing. */
  hit(on: Material, heavy: boolean, gain = 1, pan = 0) {
    const c = this.chan(gain * 1.7, pan);
    this.tone(c, 'sine', heavy ? 150 : 190, 48, heavy ? 0.9 : 0.6, 0.002, heavy ? 0.24 : 0.15);
    this.hiss(c, 'highpass', [2200], 0.7, 0.35, 0.001, 0.05);
    if (on === 'metal') this.clang(c, heavy ? 520 : 760, heavy ? 0.3 : 0.22, heavy ? 0.7 : 0.4);
    else this.hiss(c, 'bandpass', [700, 300], 2, 0.8, 0.002, 0.1);
  }

  /** A fist landing. */
  punch(heavy: boolean, gain = 1, pan = 0) {
    const c = this.chan(gain * 1.7, pan);
    this.tone(c, 'sine', heavy ? 140 : 180, 45, heavy ? 1 : 0.75, 0.002, heavy ? 0.2 : 0.13);
    this.hiss(c, 'lowpass', [1400, 300], 0.7, 0.6, 0.002, 0.07);
    this.clang(c, 1100, 0.05, 0.12);
  }

  /** The hero struck: a dull blow and the ring of his own armour. */
  hurt() {
    const c = this.chan(1, 0);
    this.tone(c, 'sine', 120, 38, 1, 0.002, 0.3);
    this.hiss(c, 'lowpass', [900, 200], 0.7, 0.7, 0.002, 0.14);
    this.clang(c, 430, 0.2, 0.45);
  }

  roll() {
    const c = this.chan(2.6, 0);
    this.hiss(c, 'bandpass', [500, 1100, 400], 0.8, 0.3, 0.08, 0.3);
    this.hiss(c, 'lowpass', [240, 90], 0.8, 0.9, 0.01, 0.18, 0.42);
    for (let i = 0; i < 4; i++) this.clang(c, 1500 + Math.random() * 1400, 0.04, 0.08, 0.36 + i * 0.07);
  }

  /** The sword leaving the scabbard, or going home. */
  blade(draw: boolean) {
    const c = this.chan(2, 0);
    this.hiss(c, 'bandpass', draw ? [2200, 5200] : [4800, 1900], 3, 0.35, 0.05, 0.28);
    this.clang(c, draw ? 1750 : 900, draw ? 0.1 : 0.12, draw ? 0.7 : 0.12, draw ? 0.22 : 0.3);
  }

  gulp() {
    const c = this.chan(0.7, 0);
    for (let i = 0; i < 3; i++) this.tone(c, 'sine', 330 - i * 25, 150, 0.28, 0.02, 0.1, i * 0.17);
  }

  heal() {
    const c = this.chan(0.5, 0);
    [262, 392, 523, 784].forEach((f, i) => this.tone(c, 'sine', f, f, 0.16, 0.18, 0.9, i * 0.06));
    this.hiss(c, 'bandpass', [900, 2600], 1.5, 0.12, 0.3, 0.6);
  }

  /** Nothing left in the flask, or no need of it. */
  no() {
    this.tone(this.chan(1.6, 0), 'triangle', 170, 120, 0.3, 0.005, 0.12);
  }

  lock(on: boolean) {
    const c = this.chan(1.6, 0);
    this.tone(c, 'sine', on ? 900 : 700, on ? 1150 : 520, 0.25, 0.004, 0.09);
  }

  /** Someone goes down: the enemy (a collapse of armour) or the hero (a long low toll as well). */
  fall(hero: boolean, gain = 1, pan = 0) {
    const c = this.chan(gain * 0.6, pan);
    const at = hero ? 0.9 : 1.1;
    this.tone(c, 'sine', 95, 32, 1, 0.004, 0.45, at);
    for (let i = 0; i < 6; i++) this.clang(c, 600 + Math.random() * 1500, 0.09, 0.2, at + i * 0.06 * (1 + Math.random()));
    if (hero) for (const f of [55, 82.6, 110.7, 131]) this.tone(c, 'triangle', f, f * 0.97, 0.3, 0.25, 3.2, 0.5);
  }
}
