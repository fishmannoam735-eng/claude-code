// All the game's sound: recordings (public/sound, made by tools/bake-sounds.py),
// several laid over one another for each event and never twice the same, with
// a little of the ruins' echo; and a few soft tones for magic.

import { Music } from './music';
import { getJson } from './net';

/** What a blade finds when it lands. */
export type Struck = 'bone' | 'flesh' | 'armour' | 'cinder' | 'wood';
/** Whose voice. */
export type Voice = 'dead' | 'man' | 'queen';

interface Packed {
  one: Record<string, string[]>;
  loop: Record<string, [number, string]>;
}
let packed: Promise<Packed> | null = null;
/** Starts fetching the recordings (called while the game loads). */
export function fetchSounds(base: string) {
  packed ??= getJson<Packed>(base + 'sound/sounds.json', 'low');
  packed.catch(() => (packed = null));
  return packed;
}

interface Take {
  buf: AudioBuffer;
  /** Where the sound begins (MP3 puts a little silence in front). */
  from: number;
}
interface Loop {
  gain: GainNode;
  pan: StereoPannerNode;
  tone: BiquadFilterNode;
}
interface Where {
  gain: number;
  pan: number;
  /** Laid over the others by how much (1 is its own loudness). */
  rate?: number | undefined;
  at?: number | undefined;
  /** Muffled above this (Hz): far off, or inside a helmet. */
  below?: number;
  echo?: number;
  /** Part of the place, not of the fighting. */
  air?: boolean;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class Sound {
  private out: GainNode;
  private echo: GainNode;
  /** Each kind of sound has its own loudness. */
  private blows: GainNode;
  private air: GainNode;
  private tune: GainNode;
  private blowsLevel = 1;
  private airLevel = 1;
  private noise: AudioBuffer;
  private muted = false;
  private takes = new Map<string, Take[]>();
  private last = new Map<string, number>();
  private loops = new Map<string, Loop>();
  private busy = 0;
  private spoke = new WeakMap<object, number>();
  readonly music: Music;
  /** The recordings are in and decoded. */
  readonly ready: Promise<void>;

  constructor(readonly ctx: BaseAudioContext, base = './') {
    const n = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    // Many sounds can land together: a limiter keeps the sum from clipping.
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -9;
    lim.ratio.value = 12;
    lim.attack.value = 0.002;
    lim.release.value = 0.12;
    this.out = ctx.createGain();
    this.out.gain.value = LOUD;
    this.out.connect(lim).connect(ctx.destination);
    [this.blows, this.air, this.tune] = [0, 1, 2].map(() => {
      const g = ctx.createGain();
      g.connect(this.out);
      return g;
    });
    // Broken walls all round: a short, dull echo.
    const len = Math.round(ctx.sampleRate * 1.3);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const h = ir.getChannelData(c);
      let low = 0;
      for (let i = 0; i < len; i++) {
        const t = i / ctx.sampleRate;
        low += (Math.random() * 2 - 1 - low) * (0.45 * Math.exp(-t * 2.5) + 0.04);
        h[i] = t < 0.018 ? 0 : low * Math.exp(-t * 5.2);
      }
    }
    const conv = ctx.createConvolver();
    conv.buffer = ir;
    this.echo = ctx.createGain();
    this.echo.gain.value = 1;
    this.echo.connect(conv).connect(this.out);
    this.music = new Music(ctx, this.tune, base);
    this.ready = this.load(base).catch((e) => console.warn('No recordings.', e));
  }

  private async load(base: string) {
    const p = await fetchSounds(base);
    const decode = async (b64: string): Promise<Take> => {
      const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const buf = await this.ctx.decodeAudioData(raw.buffer);
      const x = buf.getChannelData(0);
      let i = 0;
      while (i < x.length && Math.abs(x[i]) < 0.004) i++;
      return { buf, from: Math.max(0, i / buf.sampleRate - 0.001) };
    };
    await Promise.all([
      ...Object.entries(p.one).map(async ([k, v]) => void this.takes.set(k, await Promise.all(v.map(decode)))),
      ...Object.entries(p.loop).map(async ([k, [period, v]]) => {
        const { buf } = await decode(v);
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        // Anywhere inside will do for the seam, so long as it is one whole round.
        src.loopStart = 0.2;
        src.loopEnd = 0.2 + period;
        const gain = this.ctx.createGain();
        gain.gain.value = 0;
        const pan = this.ctx.createStereoPanner();
        const tone = this.ctx.createBiquadFilter();
        tone.type = 'lowpass';
        tone.frequency.value = 9000;
        src.connect(tone).connect(gain).connect(pan).connect(this.air);
        src.start(0, rand(0.2, period));
        this.loops.set(k, { gain, pan, tone });
      }),
    ]);
  }

  get isMuted() {
    return this.muted;
  }
  setMuted(m: boolean) {
    this.muted = m;
    this.out.gain.setTargetAtTime(m ? 0 : LOUD, this.ctx.currentTime, 0.03);
  }

  /** How loud each kind is: 1 as the game was made. */
  setLevels(blows: number, air: number, tune: number) {
    const now = this.ctx.currentTime;
    this.blowsLevel = blows;
    this.airLevel = air;
    this.blows.gain.setTargetAtTime(blows, now, 0.03);
    this.air.gain.setTargetAtTime(air, now, 0.03);
    this.tune.gain.setTargetAtTime(tune, now, 0.03);
  }

  /** One recording out of `name`, not the one it was last time, at its own small difference of pitch. */
  private play(name: string, w: Where) {
    const list = this.takes.get(name);
    // (Too quiet to hear, or more going on than an ear could follow.)
    if (!list || w.gain < 0.012 || this.busy > 40) return;
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === this.last.get(name)) i = (i + 1) % list.length;
    this.last.set(name, i);
    const { buf, from } = list[i];
    const t = this.ctx.currentTime + (w.at ?? 0);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = (w.rate ?? 1) * rand(0.94, 1.06);
    const g = this.ctx.createGain();
    g.gain.value = w.gain * rand(0.9, 1.08);
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, w.pan));
    let node: AudioNode = src;
    if (w.below) {
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = w.below;
      f.Q.value = 0.5;
      node = src.connect(f);
    }
    node.connect(g).connect(p).connect(w.air ? this.air : this.blows);
    const e = this.ctx.createGain();
    e.gain.value = (w.echo ?? 0.22) * (w.air ? this.airLevel : this.blowsLevel);
    p.connect(e).connect(this.echo);
    this.busy++;
    src.onended = () => {
      this.busy--;
      p.disconnect();
      e.disconnect();
    };
    src.start(t, from);
  }

  /** Several at once: name, loudness, pitch, how long after. */
  private lay(gain: number, pan: number, parts: [string, number, number?, number?][], more: Partial<Where> = {}) {
    for (const [name, k, rate, at] of parts) this.play(name, { gain: gain * k, pan, rate, at, ...more });
  }

  /** A channel at this loudness and place (-1 left to 1 right), for the tones. */
  private chan(gain: number, pan: number) {
    const g = this.ctx.createGain();
    g.gain.value = gain;
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p).connect(this.blows);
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

  // ------------------------------------------------------- the place

  private gust = 0;
  private due = 6;

  /**
   * Wind, the nearest fire (`fire`: how loud, and to which side), and now and
   * then something far off. `inside`: in the ring with the boss, where nothing else is alive.
   */
  ambience(dt: number, fire: { gain: number; pan: number }, inside: boolean) {
    this.gust += dt;
    const now = this.ctx.currentTime;
    const t = this.gust;
    // Slow swells that never line up, so the gusts do not repeat.
    const g = 0.5 + 0.28 * Math.sin(t * 0.37) + 0.22 * Math.sin(t * 0.83 + 1.7);
    const wind = this.loops.get('wind');
    if (wind) {
      wind.gain.gain.setTargetAtTime((inside ? 0.42 : 0.27) * (0.45 + 0.75 * g), now, 0.4);
      wind.tone.frequency.setTargetAtTime(inside ? 500 + 700 * g : 700 + 2200 * g, now, 0.4);
      wind.pan.pan.setTargetAtTime(0.35 * Math.sin(t * 0.21), now, 0.4);
    }
    const f = this.loops.get('fire');
    if (f) {
      f.gain.gain.setTargetAtTime(fire.gain * 0.75, now, 0.15);
      f.pan.pan.setTargetAtTime(fire.pan, now, 0.15);
    }
    this.due -= dt;
    if (this.due > 0) return;
    this.due = rand(11, 30);
    const pan = rand(-0.9, 0.9);
    const k = Math.random();
    if (inside || k < 0.16) this.play('thunder', { gain: 0.16, pan, air: true, rate: rand(0.6, 0.8), below: 500, echo: 0.6 });
    else if (k < 0.45) {
      const n = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) this.play('crow', { gain: 0.1, pan, air: true, at: i * rand(0.55, 0.8), rate: 0.88, below: 2400, echo: 0.8 });
    } else if (k < 0.6) this.play('wolf', { gain: 0.075, pan, air: true, rate: 0.85, below: 1300, echo: 1.2 });
    else this.play('chains', { gain: 0.05, pan, air: true, rate: 0.7, below: 5000, echo: 0.7 });
  }

  // ------------------------------------------------------- moving

  /** `size`: 1 a man in mail, more for something heavier. */
  step(gain: number, pan = 0, run = false, size = 1) {
    this.lay(gain, pan, [
      ['step', run ? 0.7 : 0.62, 1 / size],
      ['boot', run ? 0.55 : 0.52, 0.9 / size],
    ], { echo: 0.1 });
    if (size > 1.1) this.play('thump', { gain: gain * 0.45, pan, rate: 0.8 });
    // Mail shifting, not on every step.
    if (Math.random() < (run ? 0.75 : 0.45)) this.play('mail', { gain: gain * (run ? 0.13 : 0.08), pan, rate: 0.85 / size, at: 0.03, echo: 0.1 });
  }

  /** The air a weapon moves: `heavy` for the big ones. */
  swing(heavy: boolean, gain = 1, pan = 0) {
    if (heavy) this.lay(gain, pan, [['heave', 0.36, 1.35], ['swing', 0.34, 0.62, 0.1]]);
    else this.lay(gain, pan, [['swing', 0.62, 0.85]]);
  }

  /** Armour and cloth, as someone winds up. */
  shift(gain: number, pan: number) {
    this.lay(gain, pan, [['cloth', 0.4], ['mail', 0.14, 0.8, 0.05]]);
  }

  /** Off the ground: a push of the boots, and all he wears going up with him. */
  jump() {
    this.lay(1, 0, [['cloth', 0.45, 1.1], ['dirt', 0.26, 1.1], ['mail', 0.12, 0.9, 0.04]]);
  }

  /** Down again, on his boots; `hard`: with a blow, and all his weight. */
  land(hard: boolean) {
    this.lay(hard ? 1.25 : 0.8, 0, [['thump', 0.32, hard ? 0.8 : 1.15], ['dirt', 0.34, 0.9], ['mail', 0.18, 0.8, 0.02], ['plate', 0.08, 0.8, 0.03]], { echo: hard ? 0.16 : 0.08 });
  }

  roll() {
    this.lay(1, 0, [['cloth', 0.55], ['swing', 0.14, 0.6], ['dirt', 0.34, 0.95, 0.3], ['thump', 0.3, 1.1, 0.36], ['mail', 0.16, 0.8, 0.38], ['plate', 0.07, 0.8, 0.4]], { echo: 0.12 });
  }

  /** The sword leaving the scabbard, or going home. */
  blade(draw: boolean) {
    if (draw) this.lay(1, 0, [['draw', 0.42, 0.85], ['steel', 0.035, 1.3, 0.22]]);
    else this.lay(1, 0, [['draw', 0.26, 0.7], ['latch', 0.2, 0.75, 0.26]]);
  }

  // ------------------------------------------------------- blows

  /** A blade landing. */
  hit(on: Struck, heavy: boolean, gain = 1, pan = 0) {
    gain *= 1.4;
    const h = heavy ? 1 : 0.72;
    const r = heavy ? 0.86 : 1.04;
    this.play('thump', { gain: gain * h, pan, rate: r });
    const parts: Record<Struck, [string, number, number?, number?][]> = {
      // Dry: he cracks.
      bone: [['bone', 0.75, 0.8 * r], ['wood', 0.35, 1.2 * r], ['slice', 0.22, r]],
      flesh: [['flesh', 0.7, 0.8 * r], ['slice', 0.35, 0.9 * r], ['mail', 0.16, 0.9]],
      armour: [['plate', 0.6, 0.8 * r], ['steel', 0.3, 0.8 * r], ['flesh', 0.25, 0.8 * r], ['mail', 0.18, 0.8, 0.04]],
      cinder: [['plate', 0.45, 0.6 * r], ['steel', 0.2, 0.62 * r], ['bone', 0.35, 0.6 * r], ['flare', 0.22, 1.5]],
      wood: [['wood', 1.2, 0.95 * r], ['bone', 0.35, 0.6 * r]],
    };
    this.lay(gain * h, pan, parts[on]);
    if (heavy) this.play('slam', { gain: gain * 0.4, pan, rate: 1.1 });
  }

  /** A blow stopped by a shield. */
  shield(wood: boolean, heavy: boolean, gain = 1, pan = 0) {
    const g = gain * (heavy ? 1.2 : 0.9);
    if (wood) this.lay(g, pan, [['wood', 1, 0.75], ['thump', 0.7, 0.95], ['steel', 0.26, 0.85]]);
    else this.lay(g, pan, [['steel', 0.7, 0.8], ['plate', 0.7, 0.72], ['thump', 0.6], ['ring', 0.07, 1.5]]);
  }

  /** A blade knocked aside: steel on steel, and it rings. */
  parry() {
    this.lay(1.6, 0, [['steel', 0.95, 0.92], ['steel', 0.4, 1.35, 0.025], ['ring', 0.16, 1.7], ['draw', 0.3, 1.25, 0.03], ['thump', 0.5, 1.1]], { echo: 0.5 });
  }

  /** A fist or a boot landing. */
  punch(heavy: boolean, gain = 1, pan = 0) {
    gain *= 1.5;
    this.lay(gain, pan, [['fist', heavy ? 1 : 0.85, heavy ? 0.85 : 1], ['thump', heavy ? 0.8 : 0.4, 1.1], ['cloth', 0.35, 1.2], ['mail', 0.1]]);
  }

  /** The hero struck. */
  hurt(by: 'blade' | 'foot' | 'fire' = 'blade') {
    this.lay(1, 0, [['thump', 0.9, 0.8], ['breath', 0.3, 0.8, 0.08]]);
    if (by === 'blade') this.lay(1, 0, [['flesh', 0.45, 0.75], ['plate', 0.4, 0.7], ['steel', 0.16, 0.7], ['mail', 0.18, 0.8, 0.05]]);
    else if (by === 'foot') this.lay(1, 0, [['fist', 0.8, 0.8], ['plate', 0.3, 0.6], ['mail', 0.2, 0.8, 0.05]]);
    else this.lay(1, 0, [['flare', 0.5, 0.8]]);
  }

  /** A heavy weapon meeting the ground. */
  ground(gain: number, pan: number) {
    this.lay(gain, pan, [['slam', 0.6, 0.9], ['dirt', 0.35, 1.1], ['steel', 0.1, 0.7]]);
  }

  /** Someone goes down. `at`: when he reaches the ground is up to the caller. */
  fall(gain = 1, pan = 0, size = 1) {
    this.lay(gain, pan, [['slam', 0.7, 0.85 / size], ['thump', 0.8, 0.75 / size], ['rattle', 0.2, 0.75 / size, 0.03], ['mail', 0.2, 0.75, 0.12], ['dirt', 0.3, 0.8]]);
  }

  /** The hero is dead: a great slow bell. */
  toll() {
    this.play('ring', { gain: 0.42, pan: 0, rate: 0.27, below: 900, echo: 0.8 });
    this.play('thunder', { gain: 0.3, pan: 0, rate: 0.5, below: 300, at: 0.1 });
  }

  // ------------------------------------------------------- voices

  /** Someone's voice, unless he has only just used it. `size` deepens it. */
  say(who: object, voice: Voice, what: 'strike' | 'hurt' | 'die' | 'notice' | 'idle', gain = 1, pan = 0) {
    const now = this.ctx.currentTime;
    const wait = what === 'die' ? 0 : what === 'hurt' ? 0.5 : 1.1;
    if (now - (this.spoke.get(who) ?? -9) < wait) return;
    this.spoke.set(who, now);
    const k = { strike: 0.4, hurt: 0.42, die: 0.55, notice: 0.45, idle: 0.2 }[what];
    const p = { strike: 1, hurt: 1.14, die: 0.86, notice: 0.95, idle: 0.85 }[what];
    const long = what === 'die' || what === 'notice' || what === 'idle';
    if (voice === 'dead') this.play(long ? 'deadlong' : 'dead', { gain: gain * k, pan, rate: 0.84 * p, below: 5000 });
    // From inside a helmet.
    else if (voice === 'man') this.play('man', { gain: gain * k * 0.85, pan, rate: 1.05 * p, below: 1500 });
    else {
      this.play(long ? 'queen' : 'man', { gain: gain * k * 1.1, pan, rate: (long ? 1.05 : 0.95) * p, echo: 0.6 });
      this.play('deadlong', { gain: gain * k * 0.45, pan, rate: 1.3 * p, echo: 0.6 });
    }
  }

  /** Out of breath: two hard breaths. */
  winded() {
    this.lay(1, 0, [['breath', 0.4, 0.78], ['breath', 0.34, 0.72, 0.6]], { echo: 0.05 });
  }

  // ------------------------------------------------------- the rest

  gulp() {
    this.lay(1, 0, [['gulp', 0.26, 0.8], ['gulp', 0.22, 0.75, 0.34]], { echo: 0.05 });
  }

  heal() {
    const c = this.chan(0.42, 0);
    [262, 392, 523].forEach((f, i) => this.tone(c, 'sine', f, f, 0.14, 0.18, 0.9, i * 0.06));
    this.play('flare', { gain: 0.14, pan: 0, rate: 0.7 });
    this.play('breath', { gain: 0.16, pan: 0, rate: 0.75, at: 0.25 });
  }

  /** Nothing left in the flask, or no need of it, or no strength. */
  no() {
    this.lay(1, 0, [['cloth', 0.3, 0.9], ['latch', 0.05, 0.6]], { echo: 0 });
  }

  lock(on: boolean) {
    this.play('latch', { gain: 0.09, pan: 0, rate: on ? 1.25 : 0.95, echo: 0 });
  }

  /** A fire catches. */
  fire() {
    this.lay(1, 0, [['flare', 0.6, 0.6], ['blast', 0.25, 0.7], ['flare', 0.3, 0.9, 0.2]]);
  }

  /** Embers gathered: a breath of sparks. */
  gather() {
    this.play('flare', { gain: 0.3, pan: 0, rate: 0.8 });
    const c = this.chan(0.6, 0);
    [196, 294, 440].forEach((f, i) => this.tone(c, 'sine', f, f * 1.01, 0.14, 0.2, 1, i * 0.09));
  }

  /** Into the fog. */
  fog() {
    this.play('heave', { gain: 0.4, pan: 0, rate: 0.45, echo: 0.6 });
    this.hiss(this.chan(0.6, 0), 'bandpass', [250, 900, 300], 0.6, 0.45, 0.7, 1.2);
  }

  /** The fire bursts out of the boss. */
  eruption(gain = 1, pan = 0) {
    this.lay(gain, pan, [['blast', 1, 0.75], ['slam', 0.9, 0.6], ['flare', 0.5, 0.55, 0.05], ['thunder', 0.4, 0.8, 0.1]], { echo: 0.4 });
  }

  /** The boss is dead: the bell, and her music's last bars. */
  victory() {
    this.play('ring', { gain: 0.4, pan: 0, rate: 0.3, below: 1400, echo: 0.8 });
    this.music.won();
  }
}

const LOUD = 0.9;
