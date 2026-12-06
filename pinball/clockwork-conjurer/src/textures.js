// Procedural canvas textures: parchment-blueprint playfield (+ glowing ink map),
// wood grain, rune glyphs, gear emblem. Stage 3 swaps the playfield for the Gemini art.
import * as THREE from 'three';
import * as L from './layout.js';

const PX = 2; // canvas pixels per mm on the playfield
function rng(seed) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tex(c, srgb = true, rep = false) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}

// Table mm -> canvas px (y flipped: table y=0 at the canvas bottom).
const W0 = -4, W1 = L.TABLE_W + 4, H1 = L.TABLE_L + 4;
const cx = (x) => (x - W0) * PX, cy = (y) => (H1 - y) * PX;

function poly(g, pts) { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(cx(x), cy(y)) : g.moveTo(cx(x), cy(y)))); }

const RUNES = ['ᚠ', 'ᚢ', 'ᚦ', 'ᚨ', 'ᚱ', 'ᚲ', 'ᚷ', 'ᚹ', 'ᚺ', 'ᚾ', 'ᛁ', 'ᛃ', 'ᛇ', 'ᛈ', 'ᛉ', 'ᛊ', 'ᛏ', 'ᛒ', 'ᛖ', 'ᛗ', 'ᛚ', 'ᛜ', 'ᛞ', 'ᛟ'];

function gearPath(g, x, y, r, teeth, depth = 0.14) {
  g.beginPath();
  const n = teeth * 4;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = i % 4 === 1 || i % 4 === 2 ? r : r * (1 - depth);
    const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
    i ? g.lineTo(px, py) : g.moveTo(px, py);
  }
  g.closePath();
}

function runeCircle(g, x, y, r, R, glyphs = 12, seed = 1) {
  const rand = rng(seed);
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(x, y, r * 0.86, 0, Math.PI * 2); g.stroke();
  g.save(); g.font = `${Math.round(r * 0.12)}px serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i < glyphs; i++) {
    const a = (i / glyphs) * Math.PI * 2;
    g.save(); g.translate(x + Math.cos(a) * r * 0.93, y + Math.sin(a) * r * 0.93); g.rotate(a + Math.PI / 2);
    g.fillText(RUNES[Math.floor(rand() * RUNES.length)], 0, 0); g.restore();
  }
  g.restore();
  // inner star
  const k = 7; g.beginPath();
  for (let i = 0; i <= k; i++) { const a = ((i * 3) / k) * Math.PI * 2 - Math.PI / 2; const px = x + Math.cos(a) * r * 0.8, py = y + Math.sin(a) * r * 0.8; i ? g.lineTo(px, py) : g.moveTo(px, py); }
  g.stroke();
  if (R) { g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.stroke(); }
}

export function playfieldTextures() {
  const w = Math.round((W1 - W0) * PX), h = Math.round((H1 + 0) * PX);
  const c = canvas(w, h), g = c.getContext('2d');
  const e = canvas(w, h), ge = e.getContext('2d');
  const rand = rng(7);

  // --- parchment base
  const grd = g.createRadialGradient(w * 0.5, h * 0.55, 50, w * 0.5, h * 0.5, h * 0.7);
  grd.addColorStop(0, '#ead8ab'); grd.addColorStop(0.6, '#d6bd86'); grd.addColorStop(1, '#a5834e');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 90; i++) { // stains
    const x = rand() * w, y = rand() * h, r = 20 + rand() * 120;
    const sg = g.createRadialGradient(x, y, 0, x, y, r);
    sg.addColorStop(0, `rgba(120,80,30,${0.04 + rand() * 0.07})`); sg.addColorStop(1, 'rgba(120,80,30,0)');
    g.fillStyle = sg; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const img = g.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (rand() - 0.5) * 18; d[i] += n; d[i + 1] += n; d[i + 2] += n * 0.8; }
  g.putImageData(img, 0, 0);

  // --- blueprint grid in faded ink
  g.strokeStyle = 'rgba(40,70,95,0.16)'; g.lineWidth = 1;
  for (let x = 0; x <= L.TABLE_W; x += 20) { g.beginPath(); g.moveTo(cx(x), 0); g.lineTo(cx(x), h); g.stroke(); }
  for (let y = 0; y <= L.TABLE_L; y += 20) { g.beginPath(); g.moveTo(0, cy(y)); g.lineTo(w, cy(y)); g.stroke(); }
  g.strokeStyle = 'rgba(40,70,95,0.3)';
  for (let x = 0; x <= L.TABLE_W; x += 100) { g.beginPath(); g.moveTo(cx(x), 0); g.lineTo(cx(x), h); g.stroke(); }

  // --- technical drawings (ink + glow layer)
  const ink = (alpha = 0.55, lw = 2) => { g.strokeStyle = `rgba(28,58,84,${alpha})`; g.fillStyle = `rgba(28,58,84,${alpha})`; g.lineWidth = lw; };
  const glow = (col, lw = 3) => { ge.strokeStyle = col; ge.fillStyle = col; ge.lineWidth = lw; ge.shadowColor = col; ge.shadowBlur = 14; };

  // big gears behind everything
  ink(0.22, 2);
  for (const [x, y, r, t] of [[150, 430, 110, 24], [360, 470, 80, 18], [250, 640, 60, 14], [90, 260, 50, 12], [400, 300, 46, 12]]) {
    gearPath(g, cx(x), cy(y), r * PX, t); g.stroke();
    g.beginPath(); g.arc(cx(x), cy(y), r * PX * 0.35, 0, Math.PI * 2); g.stroke();
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; g.beginPath(); g.moveTo(cx(x) + Math.cos(a) * r * PX * 0.35, cy(y) + Math.sin(a) * r * PX * 0.35); g.lineTo(cx(x) + Math.cos(a) * r * PX * 0.8, cy(y) + Math.sin(a) * r * PX * 0.8); g.stroke(); }
  }

  // central magic circle between the slings (glowing ink)
  ink(0.6, 3); runeCircle(g, cx(244), cy(330), 92 * PX, 104 * PX, 16, 3);
  glow('rgba(70,220,255,0.9)', 3); runeCircle(ge, cx(244), cy(330), 92 * PX, 104 * PX, 16, 3);
  // reactor containment circles
  ink(0.5, 2); for (const r of [62, 74, 90]) { g.beginPath(); g.arc(cx(L.REACTOR.x), cy(L.REACTOR.y), r * PX, 0, Math.PI * 2); g.stroke(); }
  glow('rgba(120,200,255,0.8)', 2); ge.beginPath(); ge.arc(cx(L.REACTOR.x), cy(L.REACTOR.y), 62 * PX, 0, Math.PI * 2); ge.stroke();
  // bumper nest rune ring
  ink(0.45, 2); runeCircle(g, cx(360), cy(765), 74 * PX, 0, 12, 9);
  glow('rgba(150,120,255,0.75)', 2); runeCircle(ge, cx(360), cy(765), 74 * PX, 0, 12, 9);

  // compass rose near the plunger lane top
  ink(0.5, 2);
  const rose = (x, y, r) => { for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2, rr = k % 2 ? r * 0.5 : r; g.beginPath(); g.moveTo(cx(x), cy(y)); g.lineTo(cx(x) + Math.cos(a) * rr * PX, cy(y) + Math.sin(a) * rr * PX); g.stroke(); } g.beginPath(); g.arc(cx(x), cy(y), r * 0.3 * PX, 0, Math.PI * 2); g.stroke(); };
  rose(244, 150, 30);

  // shot guide-lines: glowing ink flows from the flippers to every shot
  const shots = [[24, 520], [95, 575], [228, 615], [330, 585], [425, 520]];
  for (const [x, y] of shots) {
    ink(0.35, 2); g.setLineDash([10, 8]); g.beginPath(); g.moveTo(cx(244), cy(170)); g.quadraticCurveTo(cx((x + 244) / 2), cy(300), cx(x), cy(y)); g.stroke(); g.setLineDash([]);
  }

  // wall outlines (ink shadow lines under the brass)
  ink(0.4, 3);
  for (const wl of L.WALLS) { poly(g, wl.pts); g.stroke(); }

  // labels
  g.save(); g.fillStyle = 'rgba(30,50,70,0.75)'; g.textAlign = 'center'; g.font = `italic bold ${11 * PX}px Georgia, serif`;
  const label = (t, x, y, rot = 0) => { g.save(); g.translate(cx(x), cy(y)); g.rotate(rot); g.fillText(t, 0, 0); g.restore(); };
  label('AETHER LOOP', 24, 470, -Math.PI / 2);
  label('GRIMOIRE', 96, 545, -0.2);
  label('CONTAINMENT', 228, 585, 0);
  label('ALEMBIC', 330, 535, 0.1);
  label('LODESTONE LIFT', 410, 505, -0.75);
  label('CHIMNEY FLUE', 464, 660, -Math.PI / 2);
  g.font = `bold ${15 * PX}px Georgia, serif`; g.fillStyle = 'rgba(70,40,20,0.7)';
  label('THE CLOCKWORK CONJURER', 244, 236, 0);
  g.font = `italic ${8 * PX}px Georgia, serif`;
  label('— a workshop of arcane mechanics —', 244, 222, 0);
  g.restore();

  // scattered rune glyphs + scribbled formulas
  g.save(); g.font = `${9 * PX}px serif`; g.fillStyle = 'rgba(30,55,80,0.35)';
  for (let i = 0; i < 140; i++) { g.fillText(RUNES[Math.floor(rand() * RUNES.length)], rand() * w, rand() * h); }
  g.font = `italic ${6 * PX}px Georgia, serif`;
  const formulas = ['Ω = ∮ aether · dθ', 'mass ∝ ink²', 'cog 24:18', '§ VII', 'tilt 6.5°', 'φ = 1.618', 'Fig. 3', 'Σ runes = 3'];
  for (let i = 0; i < 26; i++) g.fillText(formulas[i % formulas.length], rand() * w * 0.9, rand() * h);
  g.restore();

  // outside the cabinet outline: dark wood (keeps the corners clean)
  g.save(); g.globalCompositeOperation = 'destination-over'; g.restore();

  // glow layer base must be black
  const e2 = canvas(w, h), g2 = e2.getContext('2d');
  g2.fillStyle = '#000'; g2.fillRect(0, 0, w, h); g2.drawImage(e, 0, 0);

  const map = tex(c), emissive = tex(e2);
  // texture spans table x W0..W1, y 0..H1 -> UVs computed by the caller with uvOf()
  return { map, emissive, uvOf: (x, y) => [(x - W0) / (W1 - W0), y / H1] };
}

export function woodTexture(base = '#5a3418', dark = '#2e190b', w = 512, h = 512, seed = 3) {
  const c = canvas(w, h), g = c.getContext('2d'), rand = rng(seed);
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 160; i++) {
    const y = rand() * h, a = 0.05 + rand() * 0.18;
    g.strokeStyle = `rgba(${dark === '#2e190b' ? '30,15,5' : '20,10,5'},${a})`; g.lineWidth = 1 + rand() * 3;
    g.beginPath(); g.moveTo(0, y);
    for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin(x * 0.02 + i) * 4 + (rand() - 0.5) * 2);
    g.stroke();
  }
  return tex(c, true, true);
}

export function parchmentTexture(w = 512, h = 512, seed = 5) {
  const c = canvas(w, h), g = c.getContext('2d'), rand = rng(seed);
  const grd = g.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.7);
  grd.addColorStop(0, '#3d2a1c'); grd.addColorStop(1, '#1d130c');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(200,160,90,0.25)'; g.lineWidth = 2;
  runeCircle(g, w / 2, h * 0.55, w * 0.33, w * 0.4, 14, seed);
  g.font = '22px serif'; g.fillStyle = 'rgba(210,170,100,0.3)';
  for (let i = 0; i < 50; i++) g.fillText(RUNES[Math.floor(rand() * RUNES.length)], rand() * w, rand() * h);
  return tex(c);
}

export function glyphTexture(i, col = '#9ff') {
  const c = canvas(128, 128), g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
  g.shadowColor = col; g.shadowBlur = 16; g.fillStyle = col; g.font = 'bold 92px serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(RUNES[(i * 5 + 2) % RUNES.length], 64, 70);
  return tex(c);
}

export function gearEmblemTexture() {
  const c = canvas(128, 128), g = c.getContext('2d');
  g.fillStyle = '#6b4a1c'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#e8c56a'; gearPath(g, 64, 64, 54, 10, 0.2); g.fill();
  g.fillStyle = '#6b4a1c'; g.beginPath(); g.arc(64, 64, 18, 0, Math.PI * 2); g.fill();
  return tex(c);
}

export function softDot() {
  const c = canvas(64, 64), g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.3, 'rgba(255,255,255,0.6)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return tex(c, false);
}

export function clockFaceTexture() {
  const c = canvas(256, 256), g = c.getContext('2d');
  g.fillStyle = '#efe0bb'; g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#3a2a18'; g.lineWidth = 4; g.stroke();
  g.fillStyle = '#3a2a18'; g.font = 'bold 26px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const num = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2 - Math.PI / 2; g.fillText(num[i], 128 + Math.cos(a) * 96, 128 + Math.sin(a) * 96); }
  g.strokeStyle = 'rgba(58,42,24,0.5)'; g.lineWidth = 1; runeCircle(g, 128, 128, 60, 0, 10, 4);
  return tex(c);
}
