// Recorded sound (Stage D): the voices, one line at a time with each speaker's treatment,
// the recorded sound effects, and the music in three levels: quiet suspense, play and urgent.
// Shares the table's AudioContext (audio.js); a line ducks the music, the table and the effects.
import SCRIPT from '../art/voice/script.json';

const WHO = Object.fromEntries(SCRIPT.map((l) => [l.k, l.who]));
for (const k of ['hurry', 'tenSec', 'oneMore', 'strikeNow']) WHO[k] = 'Cinder';
const ROLE = { Narrator: 'narrator', Cinder: 'cinder', Isadora: 'isadora', 'The Still': 'still' };
// the line a story text is read as (the text on screen is the script's, without its voice tags)
export const LINE_OF = Object.fromEntries(SCRIPT.map((l) => [l.t.replace(/^\[\w+\] /, ''), l.k]));
// the music under each level (it is multiplied by the voice ducking and the switches)
const LEVEL = { quiet: 0.2, play: 0.38, urgent: 0.6 };
const LOOPS = { workshop: true, chapter: true, hurry: true, lightsOut: true, storm: true, ending: false };

export class Sound {
  constructor(audio, store) {
    this.a = audio; this.store = store;
    this.musicOn = store.get('cc-music') !== 'off';
    this.bufs = {}; this.lines = {}; this.queue = []; this.cur = null; this.gapT = 0; this.said = {};
    this.track = null; this.level = 'quiet'; this.tracks = {};   // name -> { src, g }
  }

  // once the table's AudioContext exists (after the first tap): buses, then decode every clip
  // the clips are a separate file on the site: start fetching it early, decode once there is a context
  preload() { return (this.pack ??= import('./sound/index.js').catch((e) => { this.pack = null; console.warn('sound pack', e); return null; })); }
  attach() {
    const a = this.a, c = a.ctx;
    if (!c || this.ctx) return;
    this.ctx = c;
    this.preload().then((p) => p && this.decode(p));
    this.voiceBus = c.createGain(); this.voiceBus.gain.value = 0.48; this.voiceBus.connect(c.destination);
    this.musicBus = c.createGain(); this.musicBus.gain.value = 0; this.musicBus.connect(c.destination);
    this.sfxBus = c.createGain(); this.sfxBus.gain.value = 0.45; this.sfxBus.connect(c.destination);
  }
  decode({ VOICE, SFX, MUSIC }) {
    const c = this.ctx;
    this.lines = VOICE;
    // the workshop music and the opening line first, then the short effects, the voices and the other music
    const all = [...Object.entries(MUSIC).map(([k, u]) => ['m:' + k, u]), ...Object.entries(VOICE).map(([k, u]) => ['v:' + k, u]), ...Object.entries(SFX).map(([k, u]) => ['s:' + k, u])];
    const rank = (j) => (j[0] === 'm:workshop' || j[0] === 'v:first' ? 0 : j[0][0] === 's' ? 1 : j[0][0] === 'v' ? 2 : 3);
    const jobs = all.sort((x, y) => rank(x) - rank(y));
    const next = () => {   // three at a time, so the page stays smooth
      const j = jobs.shift(); if (!j) return;
      // (the artifact page may not fetch() its own data: addresses, so the clip is unpacked here)
      const bin = atob(j[1].slice(j[1].indexOf(',') + 1)), u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      c.decodeAudioData(u.buffer).then((buf) => { this.bufs[j[0]] = buf; }, (e) => console.warn('sound', j[0], e)).finally(next);
    };
    next(); next(); next();
  }
  get muted() { return this.a.muted; }

  // ---- voices
  // say(key): 'story' lines queue (up to 3 waiting); a 'call' is dropped if someone is talking
  // or it was said in the last 6 s. True when the line will be heard.
  say(key, kind = 'story') {
    if (!this.ctx || this.muted || !(key in this.lines)) return false;
    const now = this.ctx.currentTime;
    if (kind === 'call' && (this.cur || this.queue.length || now - (this.said[key] ?? -99) < 6)) return false;
    if (this.queue.length >= 3) this.queue.shift();
    this.queue.push(key);
    this.said[key] = now;
    if (!this.cur && this.gapT <= 0) this.next();
    return true;
  }
  // the current line's loudness (RMS, about 0..0.5) and its speaker, or 0 and null in a pause
  voiceLevel() {
    if (!this.cur || !this.meter) return 0;
    this.meter.getFloatTimeDomainData(this.meterBuf);
    let e = 0; for (const v of this.meterBuf) e += v * v;
    return Math.sqrt(e / this.meterBuf.length);
  }
  // seconds left of the line being spoken (0 in a pause)
  lineLeft() { return this.cur ? Math.max(0, this.curEnd - this.ctx.currentTime) : 0; }
  hush() { this.queue.length = 0; if (this.cur) { try { this.cur.stop(); } catch (e) {} } }
  next() {
    const key = this.queue.shift(); if (!key) return;
    const buf = this.bufs['v:' + key];
    if (!buf) { this.next(); return; }   // (not decoded yet: skipped)
    const c = this.ctx, s = c.createBufferSource(); s.buffer = buf;
    const out = c.createGain(); out.connect(this.voiceBus);
    // who is talking and how loud (Cinder's jaw follows his own lines)
    this.talker = WHO[key] ?? null;
    if (!this.meter) { this.meter = c.createAnalyser(); this.meter.fftSize = 512; this.meterBuf = new Float32Array(512); }
    out.connect(this.meter);
    const role = key === 'ch9win' ? 'near' : ROLE[WHO[key]] ?? 'narrator';   // Isadora in person at the ending: no diary echo
    const steam = this.chain(role, s, out);
    s.start();
    if (steam) this.steam(c.currentTime + buf.duration / s.playbackRate.value - 0.15);
    this.cur = s; this.lineN = (this.lineN ?? 0) + 1; this.curEnd = c.currentTime + buf.duration / s.playbackRate.value;
    s.onended = () => { out.disconnect(); if (this.cur === s) { this.cur = null; this.gapT = 0.35; this.talker = null; } };
  }
  room(sec, decay) {   // a made-up room: noise that fades (kept per size)
    const id = sec + ':' + decay; this.irs ??= {};
    if (!this.irs[id]) {
      const c = this.ctx, n = Math.floor(c.sampleRate * sec), ir = c.createBuffer(2, n, c.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay); }
      this.irs[id] = ir;
    }
    const v = this.ctx.createConvolver(); v.buffer = this.irs[id]; return v;
  }
  gain(v) { const g = this.ctx.createGain(); g.gain.value = v; return g; }
  // each speaker's treatment (as heard on the listening pages); returns true when Cinder's steam follows
  chain(role, src, out) {
    const c = this.ctx;
    if (role === 'narrator' || role === 'near') { const r = this.room(0.8, 3), w = this.gain(role === 'near' ? 0.2 : 0.12); src.connect(out); src.connect(r); r.connect(w); w.connect(out); return false; }
    if (role === 'cinder') {   // deeper, a metal rasp (soft clip and a short comb) and steam at the end
      src.playbackRate.value = 0.94;
      const lo = c.createBiquadFilter(); lo.type = 'lowshelf'; lo.frequency.value = 220; lo.gain.value = 5;
      const sh = c.createWaveShaper(), cv = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; cv[i] = Math.tanh(2.2 * x) / Math.tanh(2.2); } sh.curve = cv;
      const dl = c.createDelay(); dl.delayTime.value = 0.0045; const fb = this.gain(0.45), wet = this.gain(0.35);
      src.connect(lo); lo.connect(sh); sh.connect(this.gain(0.8)).connect(out);
      sh.connect(dl); dl.connect(fb); fb.connect(dl); dl.connect(wet); wet.connect(out);
      return true;
    }
    if (role === 'isadora') {   // the diary: a voice from inside the book, kept clear (no repeating echo, only a soft short room)
      const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 220;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200;
      const r = this.room(1.1, 3), rw = this.gain(0.16);
      src.connect(hp); hp.connect(lp); lp.connect(this.gain(1)).connect(out);
      lp.connect(r); r.connect(rw); rw.connect(out); return false;
    }
    src.playbackRate.value = 0.96;   // the Still: a long cold echo
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
    const r = this.room(3.6, 2), rw = this.gain(0.75);
    src.connect(lp); lp.connect(this.gain(0.9)).connect(out); lp.connect(r); r.connect(rw); rw.connect(out); return false;
  }
  steam(at) {
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.a.noiseBuf;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 5200; f.Q.value = 0.7;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(0.18, at + 0.08); g.gain.exponentialRampToValueAtTime(0.001, at + 0.9);
    s.connect(f); f.connect(g); g.connect(this.voiceBus); s.start(at, Math.random()); s.stop(at + 1);
  }

  // ---- sound effects: false when the clip is not ready (the caller can fall back to a synth sound)
  sfx(key, vol = 1, delay = 0) {
    const buf = this.bufs['s:' + key];
    if (!this.ctx || this.muted || !buf) return false;
    const c = this.ctx, s = c.createBufferSource(); s.buffer = buf;
    const g = this.gain(vol); s.connect(g); g.connect(this.sfxBus); s.start(c.currentTime + delay);
    return true;
  }

  // ---- music: the track and level the game is in (each frame); a new track crossfades in
  setMusic(track, level) {
    if (!this.ctx) return;
    this.level = level;
    if (track === this.track) return;
    const c = this.ctx, t = c.currentTime;
    const old = this.tracks[this.track];
    if (old) { old.g.gain.cancelScheduledValues(t); old.g.gain.setTargetAtTime(0, t, 0.5); old.src.stop(t + 3); delete this.tracks[this.track]; }
    this.track = track;
    const buf = track && this.bufs['m:' + track];
    if (!buf) { this.track = null; return; }   // (not decoded yet: tried again next frame)
    const src = c.createBufferSource(); src.buffer = buf; src.loop = LOOPS[track];
    const g = c.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(1, t, 0.6);
    src.connect(g); g.connect(this.musicBus); src.start();
    this.tracks[track] = { src, g };
  }

  update(dt) {
    if (!this.ctx) return;
    if (this.gapT > 0 && (this.gapT -= dt) <= 0 && !this.cur) this.next();
    const t = this.ctx.currentTime, talk = !!this.cur, snap = t < (this.snapUntil ?? 0), tc = snap ? 0.03 : talk ? 0.12 : 0.5;   // a switch answers at once
    const music = this.muted || !this.musicOn ? 0 : LEVEL[this.level] * (talk ? 0.35 : 1);
    this.musicBus.gain.setTargetAtTime(music, t, tc);
    this.sfxBus.gain.setTargetAtTime(this.muted ? 0 : talk ? 0.3 : 0.45, t, tc);
    this.voiceBus.gain.setTargetAtTime(this.muted ? 0 : 0.48, t, snap ? 0.03 : 0.05);
    this.a.duck = talk ? 0.5 : 1;   // the table's own sounds
  }
  snap() { if (this.ctx) { this.snapUntil = this.ctx.currentTime + 0.4; this.update(0); } }
  setMusicOn(on) { this.musicOn = on; this.snap(); this.store.set('cc-music', on ? 'on' : 'off'); }
}
