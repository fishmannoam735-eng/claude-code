// Synthesized Web Audio for the whole table: mechanical hits, ZAP bumpers, rolling and
// ramp loops, reactor hum and a workshop ambience bed. No samples.
export class Audio {
  constructor() { this.ctx = null; this.muted = false; this.duck = 1; this.tickEvery = 1; this.tickVol = 0.035; }   // duck: lowered while a voice speaks (sound.js); tick: the workshop clock, faster when time runs short

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain(); this.master.gain.value = 0.5;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp); comp.connect(c.destination);
    this.pan = c.createStereoPanner ? (v) => { const p = c.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, v)); return p; } : () => c.createGain();
    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    // rolling loop
    this.roll = this.loop(400, 0.7); this.ramp = this.loop(2400, 2);
    // reactor hum
    this.humOsc = c.createOscillator(); this.humOsc.type = 'sawtooth'; this.humOsc.frequency.value = 55;
    const hf = c.createBiquadFilter(); hf.type = 'lowpass'; hf.frequency.value = 220;
    this.humGain = c.createGain(); this.humGain.gain.value = 0.02;
    this.humOsc.connect(hf); hf.connect(this.humGain); this.humGain.connect(this.master); this.humOsc.start();
    this.nextTick = 0; this.nextBubble = 0; this.nextThunder = c.currentTime + 20;
  }

  loop(freq, q) {
    const c = this.ctx, src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(this.master); src.start();
    return { f, g };
  }

  // ---- primitives
  env(node, t, a, peak, dec) { const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); node.connect(g); return g; }
  out(node, pan = 0) { const p = this.pan(pan); node.connect(p); p.connect(this.master); }
  tone(type, f0, f1, dur, vol, pan = 0, delay = 0) {
    if (!this.ctx || this.muted) return;
    const c = this.ctx, t = c.currentTime + delay, o = c.createOscillator();
    o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    this.out(this.env(o, t, 0.004, vol, dur), pan); o.start(t); o.stop(t + dur + 0.05);
  }
  noise(freq, q, dur, vol, pan = 0, type = 'bandpass', delay = 0, f1) {
    if (!this.ctx || this.muted) return;
    const c = this.ctx, t = c.currentTime + delay, s = c.createBufferSource(); s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    s.connect(f); this.out(this.env(f, t, 0.003, vol, dur), pan);
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  px(x) { return (x - 244) / 300; }

  // ---- table sounds
  flip(x, up) {
    if (up) { this.noise(900, 1.2, 0.07, 0.5, this.px(x)); this.tone('square', 90, 50, 0.06, 0.25, this.px(x)); this.noise(3500, 2, 0.12, 0.08, this.px(x), 'highpass', 0.03); }
    else this.noise(600, 1, 0.05, 0.18, this.px(x));
  }
  flipperHit(x, imp) { this.tone('sine', 140, 80, 0.06, Math.min(0.5, imp / 2500), this.px(x)); }
  bumper(i, x) {
    const p = this.px(x), f = 1800 * (1 + i * 0.12);
    this.tone('sawtooth', f, 120, 0.22, 0.32, p); this.tone('square', f * 0.5, 80, 0.18, 0.18, p);
    for (let k = 0; k < 4; k++) this.noise(5000 + Math.random() * 3000, 3, 0.03, 0.15, p, 'bandpass', k * 0.03);
    this.tone('sine', 70, 40, 0.15, 0.4, p);
    // the magic in the zap: an electric crackle, a rising shimmer and two bell sparkles
    for (let k = 0; k < 6; k++) this.noise(2500 + Math.random() * 4000, 6, 0.018, 0.12, p, 'bandpass', 0.01 + k * (0.015 + Math.random() * 0.02));
    this.tone('sine', 700, 2800, 0.16, 0.09, p, 0.02);
    const bells = [2093, 2637, 3136, 3951];
    for (let k = 0; k < 2; k++) { const f = bells[(i + k * 2 + Math.floor(Math.random() * 2)) % 4]; this.tone('sine', f, f, 0.35, 0.06, p, 0.05 + k * 0.06); }
  }
  sling(x) {
    const p = this.px(x);
    this.tone('square', 220, 70, 0.08, 0.3, p); this.noise(1500, 1, 0.08, 0.35, p);
    // magic: a quick rising swish, a crackle and one soft bell
    this.noise(1200, 2, 0.14, 0.12, p, 'bandpass', 0.01, 5200);
    for (let k = 0; k < 3; k++) this.noise(3000 + Math.random() * 3000, 6, 0.015, 0.08, p, 'bandpass', 0.02 + k * 0.025);
    const f = [1568, 1760, 2093][Math.floor(Math.random() * 3)]; this.tone('sine', f, f, 0.3, 0.05, p, 0.04);
  }
  rubber(x, imp) { this.tone('sine', 300, 180, 0.05, Math.min(0.3, imp / 3000), this.px(x)); }
  metal(x, imp) { const v = Math.min(0.25, imp / 4000); this.tone('triangle', 2400 + Math.random() * 600, 2200, 0.12, v, this.px(x)); this.tone('sine', 5100, 5000, 0.08, v * 0.5, this.px(x)); }
  wood(x, imp) { this.noise(700, 2, 0.05, Math.min(0.4, imp / 2500), this.px(x)); this.tone('sine', 180, 120, 0.05, Math.min(0.2, imp / 4000), this.px(x)); }
  glass(x, imp) { const v = Math.min(0.25, imp / 3000); this.tone('sine', 2900, 2850, 0.25, v, this.px(x)); this.tone('sine', 4370, 4300, 0.18, v * 0.6, this.px(x)); }
  drop(x) { this.noise(1200, 2, 0.06, 0.4, this.px(x)); this.tone('square', 160, 60, 0.1, 0.25, this.px(x)); }
  crystal(x) { for (let k = 0; k < 3; k++) this.tone('sine', 1300 * (1 + k * 0.5), 1300 * (1 + k * 0.5), 0.5, 0.12, this.px(x), k * 0.04); }
  saucer(x) { this.tone('sine', 110, 50, 0.25, 0.5, this.px(x)); this.noise(400, 1, 0.12, 0.3, this.px(x)); }
  kick(x) { this.tone('square', 120, 50, 0.1, 0.35, this.px(x)); this.noise(900, 1, 0.08, 0.4, this.px(x)); }
  plungerTick() { this.noise(3000, 4, 0.02, 0.12, 0.8); }
  launch(p) { this.noise(500, 0.8, 0.25, 0.45, 0.8, 'lowpass', 0, 2000); this.tone('triangle', 300 + p * 300, 900, 0.25, 0.15, 0.8); }
  lane(x) { this.tone('square', 1800, 1800, 0.04, 0.1, this.px(x)); }
  spinner(x) { for (let k = 0; k < 5; k++) this.noise(2500, 6, 0.02, 0.12, this.px(x), 'bandpass', k * 0.045); }
  drain() { this.tone('sawtooth', 300, 40, 0.9, 0.3); this.noise(300, 0.7, 0.6, 0.25, 0, 'lowpass'); }
  kickback() { this.tone('square', 90, 400, 0.18, 0.35, -0.6); this.noise(800, 1, 0.2, 0.3, -0.6); }
  lift() { for (let k = 0; k < 10; k++) this.noise(1800, 5, 0.03, 0.12, 0.5 - k * 0.1, 'bandpass', k * 0.16); this.tone('sine', 220, 660, 1.6, 0.12, 0.4); }
  pipe() { this.noise(400, 2, 0.9, 0.3, -0.6, 'bandpass', 0, 120); }
  clack() { this.tone('sine', 3200, 3000, 0.04, 0.2); }
  bell(last) { if (!this.ctx) return; [1, 2.76, 5.4].forEach((m, k) => this.tone('sine', 196 * m, 196 * m * 0.998, last ? 2.6 : 1.4, (last ? 0.22 : 0.15) / (k + 1), 0.2)); }   // the great clock striking
  chime() { [880, 1320, 1760].forEach((f, k) => this.tone('sine', f, f, 0.4, 0.15, 0, k * 0.06)); }
  jingle() { [523, 659, 784, 1046, 784, 1046].forEach((f, k) => this.tone('square', f, f, 0.12, 0.12, 0, k * 0.09)); }
  jackpot() { [392, 523, 659, 784, 1046, 1318].forEach((f, k) => { this.tone('sawtooth', f, f, 0.18, 0.1, 0, k * 0.08); this.tone('sine', f * 2, f * 2, 0.3, 0.06, 0, k * 0.08); }); }
  roar() { this.noise(180, 1.5, 1.2, 0.6, 0, 'bandpass', 0, 70); this.tone('sawtooth', 90, 45, 1.1, 0.25); this.tone('square', 60, 40, 1.0, 0.15); }
  overload() { this.tone('sawtooth', 60, 30, 1.0, 0.4); this.noise(200, 0.5, 1.0, 0.4, 0, 'lowpass'); this.tone('sawtooth', 200, 2400, 0.6, 0.2, 0, 1.0); this.bumper(3, 244); }
  nudge() { this.tone('sine', 60, 35, 0.2, 0.6); this.noise(150, 1, 0.15, 0.4, 0, 'lowpass'); }
  danger() { this.tone('square', 1200, 1200, 0.12, 0.2); this.tone('square', 1200, 1200, 0.12, 0.2, 0, 0.2); }
  tilt() { this.tone('sawtooth', 110, 100, 1.2, 0.4); this.tone('square', 116, 105, 1.2, 0.25); }
  ballSaved() { this.chime(); }
  wrong() { this.tone('square', 220, 110, 0.28, 0.22); this.tone('square', 165, 82, 0.32, 0.18, 0, 0.16); }
  heartbeat() { this.tone('sine', 70, 40, 0.16, 0.5); this.tone('sine', 66, 38, 0.16, 0.4, 0, 0.2); this.noise(2400, 4, 0.2, 0.08, 0, 'bandpass', 0, 600); }
  stormBreak() { this.noise(90, 0.5, 3.2, 0.6, 0, 'lowpass'); this.noise(3000, 0.7, 1.4, 0.3, 0, 'highpass'); [523, 659, 784, 1046, 1318].forEach((f, k) => this.tone('sine', f, f, 1.6, 0.08, 0, 1.2 + k * 0.18)); }
  thunder(big) { if (!this.ctx) return; this.noise(4000, 0.6, 0.12, big ? 0.55 : 0.4, 0, 'highpass'); this.noise(140, 0.7, big ? 2.2 : 1.5, big ? 0.7 : 0.5, 0, 'lowpass', 0.05, 60); this.tone('sine', 55, 35, big ? 1.6 : 1.1, big ? 0.35 : 0.25, 0, 0.05); }   // a lightning crack, then the rumble
  whistle() { if (!this.ctx) return; [1180, 1490, 1770].forEach((f, k) => this.tone('sine', f * 0.97, f, 1.6, 0.07 / (k + 1), 0.6)); this.noise(2400, 2, 1.6, 0.12, 0.6, 'bandpass'); }   // the boiler blows
  hiss() { if (!this.ctx) return; this.noise(5000, 0.8, 0.4, 0.12, 0.6, 'highpass'); }
  boom() { if (!this.ctx) return; this.noise(160, 0.7, 0.9, 0.55, 0.3, 'lowpass', 0, 50); this.tone('sine', 70, 35, 0.7, 0.3, 0.3); this.noise(1800, 1, 0.3, 0.2, 0.3); }
  whine(n) { if (!this.ctx) return; const f = 220 * 1.25 ** n; this.tone('sawtooth', f, f * 1.5, 0.9, 0.05, 0); this.tone('sine', f * 2, f * 3, 0.9, 0.05, 0); }   // the orrery spins up
  beam() { if (!this.ctx) return; [784, 1046, 1318, 1568, 2093].forEach((f, k) => this.tone('sine', f, f, 1.2, 0.07, 0, k * 0.07)); }
  rocket() { if (!this.ctx) return; this.noise(3000, 1, 0.5, 0.12, (Math.random() - 0.5) * 1.2, 'bandpass', 0, 6000); }
  pop() { if (!this.ctx) return; const pan = (Math.random() - 0.5) * 1.2; this.noise(600, 0.6, 0.35, 0.45, pan, 'lowpass'); for (let k = 0; k < 6; k++) this.noise(4000, 2, 0.03, 0.1, pan, 'bandpass', 0.15 + k * 0.06 + Math.random() * 0.05); }
  geyser() { if (!this.ctx) return; this.noise(300, 0.8, 0.8, 0.4, -0.5, 'lowpass', 0, 1400); this.tone('sine', 120, 260, 0.5, 0.15, -0.5); }
  runeFire() { if (!this.ctx) return; this.noise(900, 1, 0.6, 0.25, -0.6, 'bandpass', 0, 3000); [659, 988].forEach((f, k) => this.tone('sine', f, f, 0.6, 0.06, -0.6, k * 0.05)); }
  orb() { if (!this.ctx) return; this.tone('sine', 110, 440, 1.3, 0.12, -0.6); this.tone('triangle', 220, 880, 1.3, 0.06, -0.6); }
  boil() { if (!this.ctx) return; for (let k = 0; k < 10; k++) this.noise(500 + Math.random() * 900, 4, 0.05, 0.15, -0.6, 'bandpass', k * 0.08 + Math.random() * 0.05); }
  shriek() { if (!this.ctx) return; this.tone('sawtooth', 1400, 300, 0.9, 0.09, 0); this.tone('sawtooth', 1480, 320, 0.9, 0.06, 0); this.noise(3000, 1, 0.7, 0.2, 0, 'highpass'); }
  zap() { if (!this.ctx) return; for (let k = 0; k < 4; k++) this.noise(3000 + Math.random() * 3000, 3, 0.03, 0.08, 0, 'bandpass', k * 0.03); }
  flame() { this.noise(500, 0.8, 0.9, 0.4, -0.3, 'bandpass', 0, 2600); this.tone('sawtooth', 70, 140, 0.6, 0.12, -0.3); }

  // ---- continuous: call every frame
  update(dt, s) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.5 * this.duck, t, this.muted !== this.wasMuted ? 0.02 : this.duck < 1 ? 0.12 : 0.5);   // SOUND OFF is silent at once
    this.wasMuted = this.muted;
    const roll = this.muted ? 0 : Math.min(0.22, s.rollSpeed / 6000);
    this.roll.g.gain.setTargetAtTime(roll, t, 0.05); this.roll.f.frequency.setTargetAtTime(250 + s.rollSpeed * 0.3, t, 0.05);
    this.ramp.g.gain.setTargetAtTime(this.muted ? 0 : Math.min(0.12, s.rampSpeed / 6000), t, 0.05);
    this.humOsc.frequency.setTargetAtTime(50 + s.charge * 70, t, 0.3);
    this.humGain.gain.setTargetAtTime(this.muted ? 0 : 0.015 + s.charge * 0.05, t, 0.3);
    if (this.muted) return;
    // workshop bed: clock ticks, bubbling retorts, distant thunder
    if (t > this.nextTick) { this.nextTick = t + this.tickEvery; this.noise(4000, 8, 0.015, this.tickVol, -0.7); }
    if (t > this.nextBubble) { this.nextBubble = t + 0.15 + Math.random() * 0.5; this.tone('sine', 300 + Math.random() * 500, 700 + Math.random() * 600, 0.05, 0.02, -0.5); }
    if (t > this.nextThunder) { this.nextThunder = t + 25 + Math.random() * 30; this.noise(80, 0.6, 3.5, 0.15, 0, 'lowpass'); }
  }
}
