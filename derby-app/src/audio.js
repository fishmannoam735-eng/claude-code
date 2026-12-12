// Web Audio sounds + calliope waltz, all synthesised (no files).
let ctx = null, master = null, sfxBus = null, musBus = null, noiseBuf = null;
let rollGain = null, rollFilter = null;
export const prefs = { sound: true, music: false };
try { const p = JSON.parse(localStorage.getItem('derby_audio2') || '{}'); Object.assign(prefs, p); } catch (e) {}
function save() { try { localStorage.setItem('derby_audio2', JSON.stringify(prefs)); } catch (e) {} }

export function unlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  ctx = new AC();
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
  master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
  sfxBus = ctx.createGain(); sfxBus.gain.value = prefs.sound ? 1 : 0; sfxBus.connect(master);
  musBus = ctx.createGain(); musBus.gain.value = prefs.music ? 0.14 : 0; musBus.connect(master);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // continuous rolling rumble
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  rollFilter = ctx.createBiquadFilter(); rollFilter.type = 'lowpass'; rollFilter.frequency.value = 300;
  rollGain = ctx.createGain(); rollGain.gain.value = 0;
  src.connect(rollFilter); rollFilter.connect(rollGain); rollGain.connect(sfxBus); src.start();
}
export function setSound(on) { prefs.sound = on; save(); if (sfxBus) sfxBus.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.05); }
export function setMusic(on) { prefs.music = on; save(); if (musBus) musBus.gain.setTargetAtTime(on ? 0.14 : 0, ctx.currentTime, 0.1); }

export function roll(speed, onLane) {
  if (!ctx) return;
  const v = onLane ? Math.min(1, speed / 260) : 0;
  rollGain.gain.setTargetAtTime(v * 0.22, ctx.currentTime, 0.04);
  rollFilter.frequency.setTargetAtTime(120 + v * 260, ctx.currentTime, 0.05);
}

function tone(f, t0, dur, type = 'sine', vol = 0.3, bus = sfxBus, attack = 0.005) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t0);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(bus); o.start(t0); o.stop(t0 + dur + 0.05);
  return o;
}
function noise(t0, dur, freq, q, vol, type = 'bandpass') {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(f); f.connect(g); g.connect(sfxBus); s.start(t0, Math.random()); s.stop(t0 + dur + 0.05);
  return { f, g };
}
export function knock(strength = 1) { // ball hits wooden wall
  if (!ctx) return; const t = ctx.currentTime; const v = Math.min(1, strength);
  noise(t, 0.08, 900, 3, 0.5 * v); tone(190, t, 0.12, 'triangle', 0.35 * v);
}
export function flick() { if (!ctx) return; const t = ctx.currentTime; noise(t, 0.12, 2200, 1.2, 0.18); }
export function plunk(steps) { // ball drops into a hole, then a bell per step
  if (!ctx) return; const t = ctx.currentTime;
  tone(110, t, 0.25, 'sine', 0.6); noise(t, 0.12, 400, 2, 0.5);
  const notes = [784, 988, 1175, 1568, 1760, 2093];
  for (let i = 0; i < Math.min(6, steps); i++) {
    tone(notes[i], t + 0.12 + i * 0.09, 0.6, 'sine', 0.22); tone(notes[i] * 2.01, t + 0.12 + i * 0.09, 0.3, 'sine', 0.06);
  }
}
export function gutter() { if (!ctx) return; const t = ctx.currentTime; tone(70, t, 0.3, 'sine', 0.5); noise(t, 0.25, 250, 1, 0.3, 'lowpass'); }
export function pop() { if (!ctx) return; const t = ctx.currentTime; tone(520, t, 0.09, 'triangle', 0.2); tone(780, t + 0.05, 0.09, 'triangle', 0.15); }
export function hoof(n = 1) {
  if (!ctx) return; const t = ctx.currentTime;
  for (let i = 0; i < n * 2; i++) { const tt = t + i * 0.11 + (i % 2) * 0.03; noise(tt, 0.05, 1400 + (i % 2) * 500, 6, 0.28); tone(260 + (i % 2) * 60, tt, 0.05, 'triangle', 0.1); }
}
export function rivalHoof() { if (!ctx) return; const t = ctx.currentTime; noise(t, 0.04, 1800, 8, 0.07); noise(t + 0.09, 0.04, 1500, 8, 0.06); }
export function streak() { if (!ctx) return; const t = ctx.currentTime; [523, 659, 784, 1047].forEach((f, i) => { tone(f, t + i * 0.07, 0.35, 'square', 0.08); tone(f, t + i * 0.07, 0.4, 'sine', 0.15); }); }
export function bugle() { // short "to the post" fanfare
  if (!ctx) return; const t = ctx.currentTime;
  const seq = [[392, 0, .16], [523, .18, .16], [659, .36, .16], [784, .54, .42], [659, 1.0, .14], [784, 1.16, .6]];
  for (const [f, d, l] of seq) { tone(f, t + d, l, 'sawtooth', 0.07, sfxBus, 0.02); tone(f, t + d, l, 'square', 0.05, sfxBus, 0.02); tone(f * 2, t + d, l, 'sine', 0.05); }
}
export function beep(high) { if (!ctx) return; const t = ctx.currentTime; tone(high ? 1046 : 523, t, high ? 0.5 : 0.18, 'square', 0.1); tone(high ? 1046 : 523, t, high ? 0.5 : 0.18, 'sine', 0.2); }
export function cheer() {
  if (!ctx) return; const t = ctx.currentTime;
  for (let i = 0; i < 4; i++) noise(t + i * 0.25, 1.6, 900 + i * 300, 0.6, 0.12);
  [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, t + i * 0.12, 0.5, 'square', 0.06));
}
export function sad() { if (!ctx) return; const t = ctx.currentTime; [392, 370, 349, 262].forEach((f, i) => tone(f, t + i * 0.28, 0.4, 'triangle', 0.18)); }
export function tickBulb() { if (!ctx) return; const t = ctx.currentTime; tone(2400, t, 0.03, 'square', 0.03); }

// ---- calliope waltz (original tune), 3/4, organ-ish voice ----
const M = 60 / 168; // seconds per beat
// melody as [midi, beats]; 0 = rest. 16 bars of 3 beats.
const MEL = [
  [76, 1], [79, 1], [84, 1], [83, 2], [79, 1], [81, 1], [77, 1], [74, 1], [76, 3],
  [72, 1], [76, 1], [79, 1], [77, 2], [74, 1], [76, 1], [72, 1], [71, 1], [74, 3],
  [76, 1], [79, 1], [84, 1], [86, 2], [84, 1], [83, 1], [81, 1], [79, 1], [81, 3],
  [79, 1], [77, 1], [76, 1], [74, 1], [72, 1], [71, 1], [72, 3], [0, 3],
];
const CH = [[48, [64, 67, 72]], [53, [65, 69, 72]], [48, [64, 67, 72]], [43, [62, 65, 71]], [48, [64, 67, 72]], [53, [65, 69, 72]], [43, [62, 65, 71]], [43, [62, 67, 71]],
  [48, [64, 67, 72]], [53, [65, 69, 74]], [45, [64, 69, 72]], [50, [65, 69, 74]], [43, [62, 65, 71]], [43, [62, 67, 71]], [48, [64, 67, 72]], [48, [64, 67, 72]]];
const hz = m => 440 * Math.pow(2, (m - 69) / 12);
let musTimer = null, musNext = 0, musPos = 0;
function organ(f, t, d, v) {
  tone(f, t, d, 'sine', v * 0.6, musBus, 0.02); tone(f * 2, t, d * 0.8, 'sine', v * 0.2, musBus, 0.02); tone(f * 1.003, t, d, 'triangle', v * 0.4, musBus, 0.02);
}
function schedBar(bar, t0) {
  const [bass, ch] = CH[bar % 16];
  organ(hz(bass), t0, M * 0.8, 0.22);
  for (const b of [1, 2]) for (const n of ch) organ(hz(n - 12), t0 + b * M, M * 0.5, 0.06);
}
export function musicStart() {
  if (!ctx || musTimer) return;
  // melody beat list
  const melT = []; let b = 0; for (const [n, l] of MEL) { melT.push([b, n, l]); b += l; }
  const total = b; // 48 beats = 16 bars
  musNext = ctx.currentTime + 0.1; musPos = 0;
  musTimer = setInterval(() => {
    while (musNext < ctx.currentTime + 0.4) {
      const bar = Math.floor(musPos / 3);
      if (musPos % 3 === 0) schedBar(bar, musNext);
      for (const [bt, n, l] of melT) if (bt === musPos % total && n) organ(hz(n), musNext, M * l * 0.92, 0.13);
      musPos = (musPos + 1) % total; musNext += M;
    }
  }, 120);
}
export function musicStop() { if (musTimer) { clearInterval(musTimer); musTimer = null; } }

// ---- recorded crowd + race caller (Cadabra), decoded on first touch ----
import { SAMPLES, VOICE_SEGS } from './samples.js';
const buf = {};
let crowdGain = null, crowdFilter = null, voiceBusy = 0, lastLine = {}, lastAny = -99;
async function loadSamples() {
  for (const [k, url] of Object.entries(SAMPLES)) {
    try { const bin = atob(url.slice(url.indexOf(',') + 1)); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); buf[k] = await ctx.decodeAudioData(u.buffer); } catch (e) { console.warn('snd', k, e); }
  }
}
const _unlock = unlock;
let loaded = false;
export function unlockAll() { _unlock(); if (ctx && !loaded) { loaded = true; loadSamples(); } }
function play(name, { vol = 1, pan = 0, rate = 1, at = 0, offset = 0, dur } = {}) {
  if (!ctx || !buf[name]) return null;
  const s = ctx.createBufferSource(); s.buffer = buf[name]; s.playbackRate.value = rate;
  const g = ctx.createGain(); g.gain.value = vol;
  const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  s.connect(g); if (p) { p.pan.value = pan; g.connect(p); p.connect(sfxBus); } else g.connect(sfxBus);
  s.start(ctx.currentTime + at, offset, dur); return s;
}
// wide stereo crowd bed: two copies of the loop, offset and panned left/right
export function crowdStart() {
  if (!ctx || !buf.crowd || crowdGain) return;
  crowdFilter = ctx.createBiquadFilter(); crowdFilter.type = 'lowpass'; crowdFilter.frequency.value = 1800;
  crowdGain = ctx.createGain(); crowdGain.gain.value = 0; crowdFilter.connect(crowdGain); crowdGain.connect(sfxBus);
  const d = buf.crowd.duration;
  [[-0.75, 0], [0.75, d / 2]].forEach(([pan, off]) => {
    const s = ctx.createBufferSource(); s.buffer = buf.crowd; s.loop = true;
    const p = ctx.createStereoPanner(); p.pan.value = pan; s.connect(p); p.connect(crowdFilter); s.start(0, off);
  });
}
export function crowdLevel(x) { // 0 calm .. 1 frantic
  if (!crowdGain) { crowdStart(); if (!crowdGain) return; }
  crowdGain.gain.setTargetAtTime(0.35 + x * 0.55, ctx.currentTime, 0.6);
  crowdFilter.frequency.setTargetAtTime(1400 + x * 5000, ctx.currentTime, 0.6);
}
export function crowdHush() { if (crowdGain) crowdGain.gain.setTargetAtTime(0.15, ctx.currentTime, 1.2); }
export function cheerAt(pan, big) { play('cheer', { vol: big ? 1 : 0.75, pan, rate: 0.95 + Math.random() * 0.12 }); }
export function groanAt(pan) { play('groan', { vol: 0.8, pan, rate: 0.95 + Math.random() * 0.1 }); }
export function gaspAt(pan) { play('gasp', { vol: 0.7, pan, rate: 0.95 + Math.random() * 0.1 }); }
export function roar() { play('roar', { vol: 1, pan: -0.3 }); play('roar', { vol: 0.8, pan: 0.4, at: 0.25, rate: 0.97 }); }
// caller: lines from one recording, cut at silences (VOICE_SEGS = [[start,end],...])
export function call(i, { force = false, gap = 4.5 } = {}) {
  if (!ctx || !buf.voice || !VOICE_SEGS[i]) return false;
  const now = ctx.currentTime;
  if (!force && (now < voiceBusy || now - lastAny < gap || now - (lastLine[i] ?? -99) < 18)) return false;
  const [a, b] = VOICE_SEGS[i];
  // duck the crowd under the caller
  if (crowdGain) { const g = crowdGain.gain; g.cancelScheduledValues(now); g.setTargetAtTime(Math.max(0.15, g.value * 0.5), now, 0.08); }
  play('voice', { vol: 1.25, offset: a, dur: b - a });
  voiceBusy = now + (b - a) + 0.3; lastLine[i] = now; lastAny = now; return true;
}
export const hasVoice = () => !!buf.voice;
export const loadedSamples = () => Object.keys(buf);
// the whole sound engine sleeps while the race is paused or the app is in the background
export function setActive(on) { if (!ctx) return; try { if (on) ctx.resume(); else ctx.suspend(); } catch (e) {} }
