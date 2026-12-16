// Procedural canvas textures: parchment-blueprint playfield (+ glowing ink map),
// wood grain, rune glyphs, gear emblem. Stage 3: the playfield and annex use the Gemini
// art kit (art/process.py -> src/assets), placed at exact layout positions in code.
import * as THREE from 'three';
import * as L from './layout.js';
import bgUrl from './assets/pf-background.webp';
import inkGlowUrl from './assets/pf-inkglow.webp';
import magicUrl from './assets/emblem-magic.webp';
import reactorUrl from './assets/emblem-reactor.webp';
import nestUrl from './assets/emblem-nest.webp';
import cartUrl from './assets/emblem-cartouche.webp';
import annexUrl from './assets/annex.webp';
import annexGlowUrl from './assets/annex-glow.webp';
import backpanelUrl from './assets/backpanel.webp';
import stormUrl from './assets/window-storm.mp4';
import stormLight from './assets/window-storm-light.json';

// onload rather than decode(): decode() can reject on some browsers for large images.
const loadImg = (url) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error('art image failed to load')); i.src = url; });
export const artStatus = { loaded: 0, failed: 0 };

const PX = 3; // canvas pixels per mm on the playfield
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

// Shots the rune-ink paths lead to (from the magic circle between the slings).
export const MAGIC = { x: 244, y: 345, d: 206 };
export const SHOT_TARGETS = [[24, 540], [96, 600], [228, 640], [330, 596], [425, 548], [464, 560]];

// Rune-guidance flow maps: path k stores its distance along the path (0..1, 0 = none)
// in channel k % 3 of map k < 3 ? A : B. The playfield shader runs pulses along lit paths.
function shotPath(x, y) {
  const fx = MAGIC.x, fy = MAGIC.y, mx = (fx + x) / 2, my = (fy + y) / 2 - 40, pts = [];
  for (let k = 0; k <= 60; k++) {
    const t = k / 60, px = (1 - t) ** 2 * fx + 2 * (1 - t) * t * mx + t * t * x, py = (1 - t) ** 2 * fy + 2 * (1 - t) * t * my + t * t * y;
    if (Math.hypot(px - fx, py - fy) > MAGIC.d / 2 + 2) pts.push([px, py]);
  }
  return pts;
}
export function flowTextures() {
  const FPX = 1, w = Math.round((W1 - W0) * FPX), h = Math.round(H1 * FPX);
  const maps = [canvas(w, h), canvas(w, h)];
  for (const c of maps) { const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'lighten'; g.lineCap = 'round'; g.lineWidth = 4 * FPX; }
  SHOT_TARGETS.forEach(([x, y], k) => {
    const g = maps[k < 3 ? 0 : 1].getContext('2d'), pts = shotPath(x, y);
    for (let i = 0; i < pts.length - 1; i++) {
      const v = Math.round(20 + 235 * (i / (pts.length - 2))), col = [0, 0, 0]; col[k % 3] = v;
      g.strokeStyle = `rgb(${col.join(',')})`; g.beginPath();
      g.moveTo((pts[i][0] - W0) * FPX, (H1 - pts[i][1]) * FPX); g.lineTo((pts[i + 1][0] - W0) * FPX, (H1 - pts[i + 1][1]) * FPX); g.stroke();
    }
  });
  return maps.map((c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter; return t; });
}

export function playfieldTextures() {
  const w = Math.round((W1 - W0) * PX), h = Math.round(H1 * PX);
  const c = canvas(w, h), g = c.getContext('2d');
  const e = canvas(w, h), ge = e.getContext('2d');
  g.fillStyle = '#16100c'; g.fillRect(0, 0, w, h);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, w, h);
  const map = tex(c), emissive = tex(e);
  const mm = (v) => v * PX;

  // each piece draws if it loads: one failed picture must not lose the rest
  Promise.allSettled([bgUrl, magicUrl, reactorUrl, nestUrl, cartUrl, inkGlowUrl].map(loadImg)).then((res) => {
    const [bg, magic, reactor, nest, cart, inkGlow] = res.map((r) => (r.status === 'fulfilled' ? r.value : null));
    for (const r of res) { if (r.status === 'fulfilled') artStatus.loaded++; else { artStatus.failed++; console.warn(r.reason); } }
    // --- night blueprint (Gemini sheet, darkened in art/process.py), deeper towards the edges
    const cover = (ctx, im) => { const k = Math.max(w / im.width, h / im.height); ctx.drawImage(im, (w - im.width * k) / 2, (h - im.height * k) / 2, im.width * k, im.height * k); };
    if (bg) cover(g, bg);
    g.save(); g.globalCompositeOperation = 'multiply';
    const vg = g.createRadialGradient(w / 2, h * 0.55, h * 0.18, w / 2, h * 0.5, h * 0.8);
    vg.addColorStop(0, '#ffffff'); vg.addColorStop(1, '#3a3440'); g.fillStyle = vg; g.fillRect(0, 0, w, h); g.restore();
    // the drawings breathe: a faint copy of the linework in the glow map
    if (inkGlow) { ge.save(); ge.globalAlpha = 0.22; cover(ge, inkGlow); ge.restore(); }

    // --- emblems: luminous ink, drawn as it is on the dark sheet and again as light
    const emblem = (im, x, y, d, ink = 0.95, glow = 1) => {
      if (!im) return;
      const dd = mm(d), px = cx(x) - dd / 2, py = cy(y) - dd / 2;
      g.save(); g.globalAlpha = ink; g.drawImage(im, px, py, dd, dd); g.restore();
      // a soft bloom halo under the sharp copy in the glow map
      ge.save(); ge.globalAlpha = glow * 0.35; ge.filter = `blur(${Math.round(mm(1.6))}px)`; ge.drawImage(im, px, py, dd, dd); ge.restore();
      ge.save(); ge.globalAlpha = glow; ge.globalCompositeOperation = 'lighter'; ge.drawImage(im, px, py, dd, dd); ge.restore();
    };
    emblem(magic, MAGIC.x, MAGIC.y, MAGIC.d, 0.9, 0.5);
    emblem(reactor, L.REACTOR.x, L.REACTOR.y, 196, 0.85, 0.55);
    emblem(nest, 366, 764, 178, 0.85, 0.55);

    // --- rune-ink paths from the magic circle to every shot
    const rand = rng(17);
    for (const [x, y] of SHOT_TARGETS) {
      const pts = shotPath(x, y);
      for (const [ctx, col, lw, blur] of [[g, 'rgba(40,200,220,0.75)', 0.9, 0], [ge, 'rgba(60,235,255,0.9)', 1.0, 8]]) {
        ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = mm(lw); ctx.shadowColor = col; ctx.shadowBlur = blur; ctx.lineCap = 'round';
        poly(ctx, pts); ctx.stroke();
        // glyphs along the path
        ctx.fillStyle = col; ctx.font = `${Math.round(mm(6))}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (let k = 3; k < pts.length - 2; k += 5) {
          const [ax, ay] = pts[k], [bx, by] = pts[k + 1], ang = Math.atan2(-(by - ay), bx - ax);
          ctx.save(); ctx.translate(cx(ax) + Math.cos(ang + Math.PI / 2) * mm(4.5), cy(ay) + Math.sin(ang + Math.PI / 2) * mm(4.5)); ctx.rotate(ang);
          ctx.fillText(RUNES[Math.floor(rand() * RUNES.length)], 0, 0); ctx.restore();
        }
        ctx.restore();
      }
    }

    // --- title cartouche with engraved lettering
    const cw = 152, ch = cart ? cw * cart.height / cart.width : 92, tcy = 196;
    if (cart) g.drawImage(cart, cx(244 - cw / 2), cy(tcy + ch / 2), mm(cw), mm(ch));
    // lettering: gilt on the dark plate, and lit in the glow map so it shines like enchanted metal
    const both = (fn) => { for (const ctx of [g, ge]) { ctx.save(); fn(ctx, ctx === ge); ctx.restore(); } };
    const font = (ctx, text, size, maxW, style = 'bold') => { ctx.font = `${style} ${mm(size)}px Georgia, 'Times New Roman', serif`; const k = Math.min(1, mm(maxW) / ctx.measureText(text).width); ctx.font = `${style} ${mm(size * k)}px Georgia, 'Times New Roman', serif`; };
    const engrave = (text, y, size, maxW) => both((ctx, lit) => {
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; font(ctx, text, size, maxW);
      if (lit) { ctx.shadowColor = 'rgba(255,170,60,0.9)'; ctx.shadowBlur = mm(2.5); ctx.fillStyle = 'rgba(255,190,90,0.85)'; }
      else { ctx.fillStyle = '#000'; ctx.fillText(text, cx(244), cy(y) + mm(0.6)); ctx.fillStyle = '#f0c870'; }
      ctx.fillText(text, cx(244), cy(y));
    });
    engrave('THE CLOCKWORK', tcy + 11, 9, 92);
    engrave('CONJURER', tcy - 7, 17, 100);

    // --- rails: a thin dark groove so the brass stands out
    g.save(); g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = mm(2); g.lineJoin = 'round';
    for (const wl of L.WALLS) { poly(g, wl.pts); g.stroke(); }
    g.restore();

    // --- shot names: pale spectral lettering that glows faintly
    const label = (t, x, y, rot = 0) => both((ctx, lit) => {
      ctx.textAlign = 'center'; ctx.font = `italic bold ${Math.round(mm(9))}px Georgia, serif`;
      ctx.fillStyle = lit ? 'rgba(120,220,255,0.45)' : 'rgba(170,215,235,0.8)';
      if (lit) { ctx.shadowColor = 'rgba(80,200,255,0.8)'; ctx.shadowBlur = mm(2); }
      ctx.translate(cx(x), cy(y)); ctx.rotate(rot); ctx.fillText(t, 0, 0);
    });
    label('AETHER LOOP', 24, 470, -Math.PI / 2);
    label('GRIMOIRE', 96, 545, -0.2);
    label('CONTAINMENT', 228, 585, 0);
    label('ALEMBIC', 330, 535, 0.1);
    label('LODESTONE LIFT', 410, 505, -0.75);
    label('CHIMNEY FLUE', 464, 660, -Math.PI / 2);

    // --- the magic circle's lamps, named (Noam: "if they are multipliers they should be written next to them"):
    // the bonus multipliers along its lower arc, and what each spell gem points to
    const gild = (t, x, y, size) => both((ctx, lit) => {
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `bold ${Math.round(mm(size))}px Georgia, 'Times New Roman', serif`;
      if (lit) { ctx.shadowColor = 'rgba(255,170,60,0.9)'; ctx.shadowBlur = mm(1.8); ctx.fillStyle = 'rgba(255,190,90,0.8)'; }
      else { ctx.fillStyle = '#000'; ctx.fillText(t, cx(x), cy(y) + mm(0.5)); ctx.fillStyle = '#f0c870'; }
      ctx.fillText(t, cx(x), cy(y));
    });
    [2, 3, 4, 5, 6].forEach((x, i) => { const a = (222 + i * 24) * Math.PI / 180, r = MAGIC.d * 0.3 - 15; gild('\u00d7' + x, MAGIC.x + Math.cos(a) * r, MAGIC.y + Math.sin(a) * r, 11); });   // (just inside the jewels' arc)
    gild('BONUS', MAGIC.x, MAGIC.y - MAGIC.d * 0.3 + 34, 8);
    const mr = MAGIC.d * 0.425;
    gild('RAMP', MAGIC.x - mr, MAGIC.y - 19, 9);
    gild('ORBITS', MAGIC.x, MAGIC.y + mr - 19, 9);
    gild('COILS', MAGIC.x + mr, MAGIC.y - 19, 9);

    map.needsUpdate = true; emissive.needsUpdate = true;
  });
  // texture spans table x W0..W1, y 0..H1 -> UVs computed by the caller with uvOf()
  return { map, emissive, uvOf: (x, y) => [(x - W0) / (W1 - W0), y / H1] };
}

function imageTex(url) {
  const t = new THREE.Texture(); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  loadImg(url).then((i) => { t.image = i; t.needsUpdate = true; artStatus.loaded++; }, (e) => { artStatus.failed++; console.warn(e); });
  return t;
}
export const backpanelTexture = () => imageTex(backpanelUrl);

// Storm window: the Gemini/Veo loop as a muted inline video (blob URL: Safari will not
// play a data: URL), plus its per-frame lightning brightness (24 fps, 0..1).
export function stormVideo() {
  const b64 = stormUrl.slice(stormUrl.indexOf(',') + 1), bin = atob(b64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const v = document.createElement('video');
  Object.assign(v, { muted: true, loop: true, playsInline: true, autoplay: true, crossOrigin: 'anonymous' });
  v.setAttribute('playsinline', ''); v.setAttribute('muted', '');
  v.src = URL.createObjectURL(new Blob([bytes], { type: 'video/mp4' }));
  const tex = new THREE.VideoTexture(v); tex.colorSpace = THREE.SRGBColorSpace;
  return { video: v, tex, light: stormLight, fps: 24 };
}
// Soft-edged alpha mask so the video window blends into the still panel.
export function featherMask(edge = 0.06) {
  const c = canvas(64, 64), g = c.getContext('2d'), img = g.createImageData(64, 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const u = (x + 0.5) / 64, v = (y + 0.5) / 64, d = Math.min(u, 1 - u, v, 1 - v);
    const a = Math.max(0, Math.min(1, d / edge)) * 255, i = (y * 64 + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = a; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

// Annex desk surface (Gemini) + its turquoise-ink glow.
export function annexTextures() {
  return { map: imageTex(annexUrl), emissive: imageTex(annexGlowUrl) };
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
