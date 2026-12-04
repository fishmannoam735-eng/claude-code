import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import * as A from './audio.js';
import { t, D, setLang, applyDoc } from './i18n.js';
import * as I18N from './i18n.js';
const tr = t;
const hName = i => i === 0 ? tr('youSign') : D().rivals[i - 1];
import horseRed from '../art/horse_red.webp';
import horseBlue from '../art/horse_blue.webp';
import horseGreen from '../art/horse_green.webp';
import horseOrange from '../art/horse_orange.webp';
import horsePurple from '../art/horse_purple.webp';
import horseYellow from '../art/horse_yellow.webp';
import bgUrl from '../art/bg.webp';
import bannerUrl from '../art/banner.webp';
import signUrl from '../art/sign.webp';
import laneArtUrl from '../art/lane.webp';
import turfUrl from '../art/turf.webp';
import standUrl from '../art/stand.webp';
import woodUrl from '../art/wood.webp';
import rosetteUrl from '../art/rosette.webp';
// Gemini art: images decode async, canvases repaint when they arrive
const IMG = {}; const repaints = [];
function loadImg(k, url) { return new Promise(r => { const i = new Image(); i.onload = () => { IMG[k] = i; r(); }; i.onerror = r; i.src = url; }); }
const imgsReady = Promise.all([loadImg('lane', laneArtUrl), loadImg('turf', turfUrl), loadImg('stand', standUrl), loadImg('wood', woodUrl)]);
imgsReady.then(() => repaints.forEach(f => f()));

// ------------------------------------------------------------------ settings
const qs = new URLSearchParams(location.search);
const EMBED = false; // the standalone app never runs inside Puzzle Break
// player settings (accessibility and comfort), remembered on this device
const S = { ctl: 'drag', sweep: 1, relaxed: false, captions: true, motion: false, big: false, hint: false };
try { S.motion = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
try { Object.assign(S, JSON.parse(localStorage.getItem('derby_settings') || '{}')); } catch (e) {}
function saveS() { try { localStorage.setItem('derby_settings', JSON.stringify(S)); } catch (e) {} }
function applyS() { document.documentElement.classList.toggle('calm', !!S.motion); document.documentElement.classList.toggle('big', !!S.big); }
applyS(); applyDoc();
const STEPS = 15;
const LANE_W = 64, HALF = 32, LANE_L = 150; // physics units (lane coords: x across, y up the lane)
const BALL_R = 3.0;
const SLOPE_A = 165; // pull back down the lane
const HUMP_Y = 38, HUMP_W = 4.5, HUMP_H = 2.0, HUMP_G = 1150; // need about 68 u/s to get over
const START_Y = 9;
const RING = { x: 0, y: 120 };
const HOLES = [
  { x: 0, y: 126, r: 4.1, steps: 3, name: 'GALLOP' },
  { x: -14, y: 115, r: 4.7, steps: 2, name: 'TROT' },
  { x: 14, y: 115, r: 4.7, steps: 2, name: 'TROT' },
  { x: -23, y: 127, r: 5.2, steps: 1, name: 'WALK' },
  { x: 23, y: 127, r: 5.2, steps: 1, name: 'WALK' },
  { x: -16, y: 101, r: 5.2, steps: 1, name: 'WALK' },
  { x: 16, y: 101, r: 5.2, steps: 1, name: 'WALK' },
];
const LEVELS = {
  easy: { roll: 2.9, p: [0.56, 0.32, 0.09, 0.03], label: 'Easy' },
  normal: { roll: 2.6, p: [0.5, 0.33, 0.12, 0.05], label: 'Normal' },
  hard: { roll: 2.4, p: [0.42, 0.35, 0.16, 0.07], label: 'Hard' },
};
const RIVALS = () => D().rivals;
const LANE_COL = ['#e63946', '#3a86ff', '#2dc653', '#ff9f1c', '#9d4edd', '#ffd60a'];
const HORSE_URL = [horseRed, horseBlue, horseGreen, horseOrange, horsePurple, horseYellow];

function hashStr(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ------------------------------------------------------------------ renderer
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
const bgCanvas = document.createElement('canvas'); let bgTex = null;
{ const i = new Image(); i.onload = () => { bgCanvas.width = i.width; bgCanvas.height = i.height; const g = bgCanvas.getContext('2d'); g.filter = 'brightness(.55) saturate(1.1)'; g.drawImage(i, 0, 0);
  const v = g.createRadialGradient(i.width / 2, i.height * 0.55, i.width * 0.3, i.width / 2, i.height * 0.55, i.height * 0.75); v.addColorStop(0, 'rgba(10,2,12,0)'); v.addColorStop(1, 'rgba(10,2,12,.7)'); g.filter = 'none'; g.fillStyle = v; g.fillRect(0, 0, i.width, i.height); bgTex = new THREE.CanvasTexture(bgCanvas); bgTex.colorSpace = THREE.SRGBColorSpace; scene.background = bgTex; fitBg(); }; i.src = bgUrl; }
function fitBg() { if (!bgTex) return; const a = window.innerWidth / window.innerHeight, ia = bgCanvas.width / bgCanvas.height; bgTex.center.set(0.5, 0.6); if (a < ia) bgTex.repeat.set(a / ia, 1); else bgTex.repeat.set(1, ia / a); }

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.3;
const camera = new THREE.PerspectiveCamera(36, 1, 1, 4000);
scene.background = new THREE.Color(0x120814);
const composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.45, 0.88); composer.addPass(bloom); composer.addPass(new OutputPass());

scene.add(new THREE.HemisphereLight(0xffe2b8, 0x3a1830, 0.55));
const key = new THREE.DirectionalLight(0xfff0d8, 1.5); key.position.set(-60, 170, 60); scene.add(key); scene.add(key.target);
key.target.position.set(0, 10, -80); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0006; key.shadow.normalBias = 0.4;
Object.assign(key.shadow.camera, { left: -110, right: 110, top: 140, bottom: -140, near: 10, far: 500 }); key.shadow.camera.updateProjectionMatrix();
// warm spotlight pools on the lane, like fairground lamps overhead
for (const [x, z] of [[-30, -20], [30, -70]]) { const sl = new THREE.SpotLight(0xffc070, 9000, 300, 0.55, 0.6, 1.7); sl.position.set(x, 120, z); sl.target.position.set(0, 5, z - 30); scene.add(sl); scene.add(sl.target); }
const warm = new THREE.PointLight(0xffb060, 1100, 260, 1.6); warm.position.set(0, 70, -60); scene.add(warm);

// lane frame: x across, U up the lane, N out of the lane surface
const TH = THREE.MathUtils.degToRad(11);
const U = new THREE.Vector3(0, Math.sin(TH), -Math.cos(TH));
const N = new THREE.Vector3(0, Math.cos(TH), Math.sin(TH));
function humpH(y) { const u = (y - HUMP_Y) / HUMP_W; return HUMP_H * Math.exp(-u * u); }
function humpDH(y) { const u = (y - HUMP_Y) / HUMP_W; return HUMP_H * Math.exp(-u * u) * (-2 * u / HUMP_W); }
function lanePos(x, y, h = 0, out = new THREE.Vector3()) {
  return out.set(x, 0, 0).addScaledVector(U, y).addScaledVector(N, h);
}
const laneGroup = new THREE.Group(); scene.add(laneGroup);

// ------------------------------------------------------------------ textures
function woodCanvas(w, h, base = [176, 112, 58], planks = 6, vertical = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  const rnd = mulberry(7);
  const n = planks, pw = (vertical ? w : h) / n;
  for (let i = 0; i < n; i++) {
    const k = 0.85 + rnd() * 0.25;
    g.fillStyle = `rgb(${base[0] * k | 0},${base[1] * k | 0},${base[2] * k | 0})`;
    if (vertical) g.fillRect(i * pw, 0, pw, h); else g.fillRect(0, i * pw, w, pw);
    for (let j = 0; j < 70; j++) { // grain
      g.strokeStyle = `rgba(${rnd() < 0.5 ? '70,35,10' : '255,220,170'},${0.04 + rnd() * 0.07})`; g.lineWidth = 0.6 + rnd() * 1.6;
      g.beginPath();
      if (vertical) { const x = i * pw + rnd() * pw; g.moveTo(x, 0); for (let y = 0; y <= h; y += 40) g.lineTo(x + Math.sin(y * 0.01 + j) * 3 * rnd(), y); }
      else { const y = i * pw + rnd() * pw; g.moveTo(0, y); for (let x = 0; x <= w; x += 40) g.lineTo(x, y + Math.sin(x * 0.01 + j) * 3 * rnd()); }
      g.stroke();
    }
    g.fillStyle = 'rgba(40,18,4,.55)'; if (vertical) g.fillRect(i * pw, 0, 2, h); else g.fillRect(0, i * pw, w, 2);
  }
  return c;
}
const PX = 10; // canvas px per lane unit
function laneTexture() {
  const W = LANE_W * PX, H = (LANE_L + 4) * PX;
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const toC = (x, y) => [(x + HALF) * PX, H - y * PX];
  const paint = () => {
    if (IMG.lane) g.drawImage(IMG.lane, 0, 0, W, H); else g.drawImage(woodCanvas(W, H, [178, 108, 52], 8, true), 0, 0);
    const [cx, cy] = toC(RING.x, RING.y);
    const label = (txt, x, y, size) => { g.font = `900 ${size}px Georgia,"Times New Roman",serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 5; g.strokeStyle = 'rgba(40,15,0,.75)'; g.strokeText(txt, x, y); g.fillStyle = '#fff6dc'; g.fillText(txt, x, y); };
    // small painted value under each hole
    for (const h of HOLES) {
      const [x, y] = toC(h.x, h.y); const r = h.r * PX;
      const sh = g.createRadialGradient(x, y + 3, r * 0.8, x, y + 3, r + 10); sh.addColorStop(0, 'rgba(0,0,0,.55)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = sh; g.beginPath(); g.arc(x, y + 3, r + 10, 0, 7); g.fill();
      const hg = g.createRadialGradient(x, y - r * 0.35, r * 0.1, x, y, r);
      hg.addColorStop(0, '#000'); hg.addColorStop(0.75, '#070402'); hg.addColorStop(1, '#2a1a0c');
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = hg; g.fill();
      { const sx = h.x === 0 ? 0 : Math.sign(h.x); label(String(h.steps), x + sx * (r + 20), sx ? y : y + r + 22, 40); }
    }
    // hump: two painted stripes on its edges
    for (const yy of [HUMP_Y - HUMP_W * 1.1, HUMP_Y + HUMP_W * 1.1]) { const [, py] = toC(0, yy); g.fillStyle = 'rgba(120,20,20,.8)'; g.fillRect(0, py - 4, W, 8); g.fillStyle = 'rgba(255,220,150,.55)'; g.fillRect(0, py + 4, W, 2); }
    // foul line
    const [, fy] = toC(0, 22);
    g.fillStyle = 'rgba(255,240,200,.85)'; g.fillRect(14, fy, W - 28, 5);
    label(tr('rollSign'), W / 2, fy - 28, 34);
    g.fillStyle = 'rgba(40,14,4,.6)'; g.fillRect(0, 0, W, (H - LANE_L * PX) + 6);
    t.needsUpdate = true;
  };
  paint(); repaints.push(paint); return t;
}

// ------------------------------------------------------------------ lane mesh (with the hump in the geometry)
{
  const segY = 300;
  const geo = new THREE.PlaneGeometry(LANE_W, LANE_L + 4, 1, segY);
  const p = geo.attributes.position, uv = geo.attributes.uv;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i) + (LANE_L + 4) / 2 - 2;
    lanePos(x, y, humpH(y), v); p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  const map = laneTexture();
  const ac = document.createElement('canvas'); ac.width = LANE_W * 4; ac.height = (LANE_L + 4) * 4; const ag = ac.getContext('2d');
  ag.fillStyle = '#fff'; ag.fillRect(0, 0, ac.width, ac.height); ag.fillStyle = '#000';
  for (const h of HOLES) { ag.beginPath(); ag.arc((h.x + HALF) * 4, ac.height - h.y * 4, h.r * 4, 0, 7); ag.fill(); }
  const mat = new THREE.MeshPhysicalMaterial({ map, bumpMap: map, bumpScale: 1.2, alphaMap: new THREE.CanvasTexture(ac), alphaTest: 0.5, roughness: 0.48, clearcoat: 0.35, clearcoatRoughness: 0.3 });
  const lane = new THREE.Mesh(geo, mat); lane.receiveShadow = true; laneGroup.add(lane);
  // the holes: dark wooden tubes going down into the cabinet
  const tubeMat = new THREE.MeshBasicMaterial({ color: 0x140904, side: THREE.BackSide });
  const cupMat = new THREE.MeshBasicMaterial({ color: 0x020100 });
  const yAxis = new THREE.Vector3(0, 1, 0);
  for (const h of HOLES) {
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(h.r, h.r * 0.92, 9, 36, 1, true), tubeMat);
    tube.position.copy(lanePos(h.x, h.y, -4.5)); tube.quaternion.setFromUnitVectors(yAxis, N); laneGroup.add(tube);
    const cup = new THREE.Mesh(new THREE.CircleGeometry(h.r, 32), cupMat);
    cup.position.copy(lanePos(h.x, h.y, -8.9)); cup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), N); laneGroup.add(cup);
  }
}

// rails
const railCanvas = woodCanvas(256, 1024, [150, 30, 34], 3, true);
const railTex = new THREE.CanvasTexture(railCanvas); railTex.colorSpace = THREE.SRGBColorSpace; railTex.anisotropy = 8;
railTex.center.set(0.5, 0.5); railTex.rotation = Math.PI / 2;
repaints.push(() => { if (IMG.wood) { railCanvas.getContext('2d').drawImage(IMG.wood, 0, 0, 256, 1024); railTex.needsUpdate = true; } });
const railMat = new THREE.MeshPhysicalMaterial({ map: railTex, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15 });
const goldMat = new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 0.9, roughness: 0.28 });
const darkWood = new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(woodCanvas(512, 256, [92, 50, 22], 4, false)), roughness: 0.6 });
darkWood.map.colorSpace = THREE.SRGBColorSpace;
function boxAlongLane(x, y0, y1, w, hgt, mat, h0 = 0) {
  const len = y1 - y0; const m = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, len), mat);
  const c = lanePos(x, (y0 + y1) / 2, h0 + hgt / 2); m.position.copy(c);
  m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), N, U.clone().negate()));
  m.castShadow = true; m.receiveShadow = true; laneGroup.add(m); return m;
}
for (const s of [-1, 1]) {
  boxAlongLane(s * (HALF + 3), -14, LANE_L + 4, 6, 9, railMat, -3);
  boxAlongLane(s * (HALF + 0.6), -14, LANE_L + 4, 1.4, 1.0, goldMat, 6);
}
boxAlongLane(0, LANE_L + 2, LANE_L + 6, LANE_W + 12, 12, railMat, -3); // back wall
// front gutter + front panel
boxAlongLane(0, -14, -2, LANE_W, 1.5, darkWood, -6);
boxAlongLane(0, -16, -14, LANE_W + 12, 9, railMat, -8);
boxAlongLane(0, -16.2, -15.8, LANE_W + 12.4, 1.0, goldMat, 1);
// lane lip at the front
boxAlongLane(0, -2.2, -0.6, LANE_W, 1.2, goldMat, -1.2);

// chrome hole rims + lucky glow rings
const rimMat = new THREE.MeshStandardMaterial({ color: 0xf6efe0, metalness: 1, roughness: 0.18 });
const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,220,140,.8)'); r.addColorStop(1, 'rgba(255,160,40,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
for (const h of HOLES) {
  const t = new THREE.Mesh(new THREE.TorusGeometry(h.r + 0.25, 0.42, 10, 40), rimMat);
  t.position.copy(lanePos(h.x, h.y, 0.15)); t.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), N); t.castShadow = true; laneGroup.add(t);
  h.rim = t;
  const gm = new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(h.r + 0.6, h.r + 2.4, 40), gm);
  ring.position.copy(lanePos(h.x, h.y, 0.3)); ring.quaternion.copy(t.quaternion); laneGroup.add(ring); h.glow = ring;
  const fl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffe0a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  fl.scale.set(26, 26, 1); fl.position.copy(lanePos(h.x, h.y, 2)); laneGroup.add(fl); h.flash = fl; h.flashT = 0;
}

// ------------------------------------------------------------------ the arena: life-size horses on tiered tracks across the view
const FLOOR_Y = -95;                       // the lane front is at waist height (world units ~ cm)
const TIERS = 6, TRACK_D = 70;
// layout depends on the screen: a phone held upright gets shorter tracks so the finish stays in view
let L = null;
const layoutFor = portrait => portrait ? { half: 165, trk: 420, rise: 84, depth: 80, z0: 600, hgt: 96 } : { half: 300, trk: 1100, rise: 80, depth: 90, z0: 580, hgt: 140 };
let TRACK_HALF = 300, RUN_X0 = 0, RUN_X1 = 0;
const tierZ = i => -L.z0 - i * L.depth, tierY = i => FLOOR_Y + 20 + i * L.rise;
const arena = new THREE.Group(); scene.add(arena);
scene.fog = new THREE.Fog(0x120814, 700, 2200);
// arena light with its own big shadow map
const sun = new THREE.DirectionalLight(0xffe6c0, 1.3); sun.position.set(-300, 600, 100); sun.target.position.set(0, FLOOR_Y, -800);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0008; sun.shadow.normalBias = 2;
Object.assign(sun.shadow.camera, { left: -500, right: 500, top: 700, bottom: -700, near: 50, far: 2000 }); sun.shadow.camera.updateProjectionMatrix();
scene.add(sun); scene.add(sun.target);
// floor: dark boardwalk
{
  const c = woodCanvas(512, 512, [70, 40, 22], 8, false); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(8, 12); t.anisotropy = 8;
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(1600, 2000), new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }));
  fl.rotation.x = -Math.PI / 2; fl.position.set(0, FLOOR_Y, -700); fl.receiveShadow = true; scene.add(fl);
}
// cabinet body under the roll lane
{
  const body = new THREE.Mesh(new THREE.BoxGeometry(LANE_W + 12, 90, 150), railMat);
  body.position.set(0, FLOOR_Y + 45, -70); body.castShadow = body.receiveShadow = true; scene.add(body);
}
// tracks
const turfTex = new THREE.CanvasTexture(document.createElement('canvas'));
let trackFaces = [];
const bulbs = [];
const texLoader = new THREE.TextureLoader();
const horseTex = HORSE_URL.map(u => { const t = texLoader.load(u); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; });
const horses = [], fins = [];
const checkerTex = (cols, rows) => { const c = document.createElement('canvas'); c.width = cols * 16; c.height = rows * 16; const g = c.getContext('2d'); for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) { g.fillStyle = (r + k) % 2 ? '#111' : '#fff'; g.fillRect(k * 16, r * 16, 16, 16); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; return t; };
const fitFont = (g, text, wt, size, max) => { g.font = `${wt} ${size}px Georgia,"Times New Roman",Arial,serif`; const w = g.measureText(text).width; if (w > max) g.font = `${wt} ${Math.floor(size * max / w)}px Georgia,"Times New Roman",Arial,serif`; };
const signTex = (text, bg) => { const c = document.createElement('canvas'); c.width = 512; c.height = 160; const g = c.getContext('2d'); g.fillStyle = bg; g.beginPath(); g.roundRect(8, 8, 496, 144, 28); g.fill(); g.strokeStyle = '#ffd23f'; g.lineWidth = 10; g.stroke(); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; fitFont(g, text, 900, 96, 460); g.fillText(text, 256, 86); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
let START_X = 0, FIN_X = 0;
// the tracks are a finite stand (so its ends give the eye perspective); trk = half width, fitted to the screen
function buildArena(portrait, trk) {
  const nl = layoutFor(portrait);
  if (L && L.half === nl.half && (!trk || Math.abs(L.trk - trk) < 2)) return;
  if (!L || L.half !== nl.half) L = nl; if (trk) L.trk = trk;
  const TRK = L.trk, wid = L.hgt * (835 / 632);
  START_X = -TRK + wid * (portrait ? 0.62 : 1) + 16; FIN_X = TRK - (portrait ? 16 : 28); // a phone gets a longer run: the horses' tails may hang over the left end
  arena.clear(); trackFaces = []; bulbs.length = 0; fins.length = 0;
for (let i = 0; i < TIERS; i++) {
  const y = tierY(i), z = tierZ(i), hgt = y - FLOOR_Y;
  const top = new THREE.MeshStandardMaterial({ color: 0x3a8a3a, roughness: 0.85 });
  const fc = document.createElement('canvas'); fc.width = 2048; fc.height = 128; const ft = new THREE.CanvasTexture(fc); ft.colorSpace = THREE.SRGBColorSpace; ft.anisotropy = 8;
  const front = new THREE.MeshStandardMaterial({ map: ft, roughness: 0.4, emissive: 0xffffff, emissiveMap: ft, emissiveIntensity: 0.25 });
  const side = new THREE.MeshStandardMaterial({ color: 0x5a0d14, roughness: 0.5 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(TRK * 2, hgt, TRACK_D), [side, side, top, side, front, side]);
  box.position.set(0, FLOOR_Y + hgt / 2, z); box.castShadow = box.receiveShadow = true; arena.add(box);
  // white rail along the back of each track
  const rail = new THREE.Mesh(new THREE.BoxGeometry(TRK * 2, 3, 3), new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.4 }));
  rail.position.set(0, y + 28, z - TRACK_D / 2 + 4); rail.castShadow = true; arena.add(rail);
  for (let x = -TRK + 10; x <= TRK; x += 60) { const p = new THREE.Mesh(new THREE.BoxGeometry(2.5, 28, 2.5), rail.material); p.position.set(x, y + 14, z - TRACK_D / 2 + 4); arena.add(p); }
  // chequered finish post
  const fcv = document.createElement('canvas'); fcv.width = 32; fcv.height = 256; const fg = fcv.getContext('2d');
  for (let r = 0; r < 16; r++) for (let k = 0; k < 2; k++) { fg.fillStyle = (r + k) % 2 ? '#111' : '#fff'; fg.fillRect(k * 16, r * 16, 16, 16); }
  const fin = new THREE.Mesh(new THREE.BoxGeometry(8, 110, 8), new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(fcv), roughness: 0.5 }));
  fin.position.set(FIN_X, y + 55, z + 10); fin.castShadow = true; arena.add(fin); fins.push(fin);
  // finish: chequered band across the turf; start: white line and a green post
  const band = new THREE.Mesh(new THREE.PlaneGeometry(14, TRACK_D - 4), new THREE.MeshStandardMaterial({ map: checkerTex(2, 9), roughness: 0.6 }));
  band.rotation.x = -Math.PI / 2; band.position.set(FIN_X, y + 0.6, z); band.receiveShadow = true; arena.add(band);
  const sl = new THREE.Mesh(new THREE.PlaneGeometry(5, TRACK_D - 4), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }));
  sl.rotation.x = -Math.PI / 2; sl.position.set(START_X, y + 0.6, z); sl.receiveShadow = true; arena.add(sl);
  const sp = new THREE.Mesh(new THREE.BoxGeometry(6, 70, 6), new THREE.MeshStandardMaterial({ color: 0x2ecc40, roughness: 0.4 }));
  sp.position.set(START_X, y + 35, z + 10); sp.castShadow = true; arena.add(sp);
  trackFaces.push({ top, fc, ft, i, u: 30 / (2 * TRK) });
}
  // START and FINISH signs over the top track
  const topY = tierY(TIERS - 1) + L.hgt * 1.25, sz = Math.max(TRK * 0.32, 80);
  [[START_X, tr('startSign'), '#1f8a3a'], [FIN_X, tr('finishSign'), '#b3122a']].forEach(([x, txt, bg]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(sz, sz * 160 / 512), new THREE.MeshBasicMaterial({ map: signTex(txt, bg), transparent: true }));
    m.position.set(x, topY, tierZ(TIERS - 1)); arena.add(m);
    const pole = new THREE.Mesh(new THREE.BoxGeometry(4, topY - tierY(TIERS - 1), 4), goldMat); pole.position.set(x, (topY + tierY(TIERS - 1)) / 2, tierZ(TIERS - 1) - 2); arena.add(pole);
  });
  paintTracks(); buildBoard(); buildBulbs(); buildHorses();
}
function paintTracks() {
  if (IMG.turf) {
    const c = turfTex.image; c.width = IMG.turf.width; c.height = IMG.turf.height; c.getContext('2d').drawImage(IMG.turf, 0, 0);
    turfTex.colorSpace = THREE.SRGBColorSpace; turfTex.wrapS = THREE.RepeatWrapping; turfTex.repeat.set(1, 1); turfTex.needsUpdate = true;
    for (const t of trackFaces) { t.top.map = turfTex; t.top.color.set(0xffffff); t.top.needsUpdate = true; }
  }
  for (const t of trackFaces) {
    const g = t.fc.getContext('2d'), W = t.fc.width, H = t.fc.height;
    if (IMG.wood) { g.save(); g.translate(W / 2, H / 2); g.rotate(Math.PI / 2); g.drawImage(IMG.wood, -H / 2, -W / 2, H, W); g.restore(); } else { g.fillStyle = '#7a1020'; g.fillRect(0, 0, W, H); }
    g.fillStyle = LANE_COL[t.i]; g.fillRect(0, 0, W, 12); g.fillRect(0, H - 10, W, 10);
    g.fillStyle = LANE_COL[t.i]; const lx = t.u * W; g.beginPath(); g.arc(lx, H / 2, 46, 0, 7); g.fill(); g.strokeStyle = '#e8b64a'; g.lineWidth = 6; g.stroke();
    g.font = '900 64px Georgia,serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = t.i === 5 ? '#3a2a00' : '#fff'; g.fillText(String(t.i + 1), lx, H / 2 + 4);
    g.font = '700 44px Georgia,"Times New Roman",Arial,serif'; g.textAlign = 'left'; g.direction = 'ltr'; g.fillStyle = '#ffe2a0'; g.fillText(t.i === 0 ? tr('youSign') : RIVALS()[t.i - 1], lx + 65, H / 2 + 3);
    t.ft.needsUpdate = true;
  }
}
repaints.push(paintTracks);
// grandstand billboard with the title, behind the top track
const boardTex = (() => {
  const c = document.createElement('canvas'); c.width = 2064; c.height = 640; const g = c.getContext('2d'); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const paint = () => {
    g.fillStyle = '#1a0610'; g.fillRect(0, 0, c.width, c.height);
    if (IMG.stand) g.drawImage(IMG.stand, 0, 0, c.width, 512);
    const ry = 560; const W = c.width;
    g.fillStyle = '#8a1020'; g.beginPath(); g.moveTo(W * 0.25, ry - 60); g.lineTo(W * 0.75, ry - 60); g.lineTo(W * 0.72, ry); g.lineTo(W * 0.75, ry + 60); g.lineTo(W * 0.25, ry + 60); g.lineTo(W * 0.28, ry); g.closePath(); g.fill();
    g.strokeStyle = '#e8b64a'; g.lineWidth = 8; g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle'; fitFont(g, tr('board'), 900, 96, W * 0.42);
    g.lineWidth = 12; g.strokeStyle = '#4a0a00'; g.strokeText(tr('board'), W / 2, ry + 4);
    const tg = g.createLinearGradient(0, ry - 50, 0, ry + 50); tg.addColorStop(0, '#fff2b0'); tg.addColorStop(0.5, '#ffc93c'); tg.addColorStop(1, '#e07b12');
    g.fillStyle = tg; g.fillText(tr('board'), W / 2, ry + 4); t.needsUpdate = true;
  };
  paint(); repaints.push(paint); return t;
})();
function buildBoard() {
  const w = L.half * 4.6;
  const bb = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 640 / 2064), new THREE.MeshBasicMaterial({ map: boardTex, fog: false }));
  bb.position.set(0, tierY(TIERS - 1) + w * 0.12, tierZ(TIERS - 1) - 260); arena.add(bb);
}
// bulbs along the front edge of every track
function buildBulbs() {
  const pts = [];
  for (let i = 0; i < TIERS; i++) for (let x = -L.trk + 8; x <= L.trk; x += 24) pts.push(new THREE.Vector3(x, tierY(i) + 1.5, tierZ(i) + TRACK_D / 2 + 1.5));
  const geo = new THREE.SphereGeometry(2.2, 10, 8);
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.4, 2.0), toneMapped: false });
  const inst = new THREE.InstancedMesh(geo, mat, pts.length);
  const m = new THREE.Matrix4();
  pts.forEach((p, i) => { m.makeTranslation(p.x, p.y, p.z); inst.setMatrixAt(i, m); inst.setColorAt(i, new THREE.Color(0xfff0b0)); });
  arena.add(inst);
  const pg = new THREE.BufferGeometry().setFromPoints(pts);
  const cols = new Float32Array(pts.length * 3); pg.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const halo = new THREE.Points(pg, new THREE.PointsMaterial({ size: 14, map: glowTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  arena.add(halo);
  bulbs.push({ inst, halo, n: pts.length, cols });
}
let bulbMode = S.motion ? 'steady' : 'chase';
function updateBulbs(t) {
  const { inst, halo, n, cols } = bulbs[0]; const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    let on;
    if (bulbMode === 'steady') on = true;
    else if (bulbMode === 'chase') on = ((i + Math.floor(t * 8)) % 3) !== 0;
    else if (bulbMode === 'flash') on = Math.floor(t * 4) % 2 === 0; // 2 flashes a second: under the 3-a-second seizure limit
    else on = ((i + Math.floor(t * 3)) % 4) !== 0;
    const k = on ? 1 : 0.18;
    c.setRGB(k, 0.86 * k, 0.5 * k); inst.setColorAt(i, c);
    cols[i * 3] = k; cols[i * 3 + 1] = 0.7 * k; cols[i * 3 + 2] = 0.3 * k;
  }
  inst.instanceColor.needsUpdate = true; halo.geometry.attributes.color.needsUpdate = true;
}

// life-size carousel horses on brass poles (the cut-out faces right, so they race left to right)
function buildHorses() {
for (let i = 0; i < TIERS; i++) {
  const tex = horseTex[i];
  const hgt = L.hgt, wid = hgt * (835 / 632), k = hgt / 150;
  const g = new THREE.Group();
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 260 * k, 12), goldMat); rod.position.set(wid * 0.05, 120 * k, 0); rod.castShadow = true;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(14, 16, 5, 24), goldMat); base.position.set(wid * 0.05, 2.5, 0); base.castShadow = true;
  const mat = new THREE.MeshStandardMaterial({ map: tex, color: 0xaeb8d4, transparent: true, alphaTest: 0.35, roughness: 0.4, metalness: 0.0, side: THREE.DoubleSide, emissive: 0xb8c8e8, emissiveMap: tex, emissiveIntensity: 0.06 });
  // richer paint: push saddle/mane colours and contrast without making the white body glow
  mat.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n{ vec3 c = diffuseColor.rgb; float l = dot(c, vec3(0.299,0.587,0.114)); float ch = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)); float k = mix(0.3, 2.2, smoothstep(0.35, 0.6, ch / max(max(c.r, max(c.g, c.b)), 0.001))); c = clamp(mix(vec3(l), c, k), 0.0, 1.0); diffuseColor.rgb = clamp((c - 0.5) * 1.15 + 0.5, 0.0, 1.0); }'); };
  const sp = new THREE.Mesh(new THREE.PlaneGeometry(wid, hgt), mat);
  sp.position.set(0, 95 * k, 0); sp.castShadow = true;
  sp.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.35 });
  g.add(sp);
  g.position.set(RUN_X0, tierY(i), tierZ(i) + 5);
  arena.add(g);
  const old = horses[i];
  horses[i] = Object.assign(old || { shown: 0, steps: 0, bob: 0, name: '', next: 0 }, { g, sp, wid, base: 95 * k, amp: 14 * k });
}
// your horse: a gently pulsing YOU tag on its saddle
{
  const h0 = horses[0], k = L.hgt / 150;
  const c = document.createElement('canvas'); c.width = 256; c.height = 104; const g = c.getContext('2d');
  g.fillStyle = '#e63946'; g.beginPath(); g.roundRect(8, 8, 240, 88, 24); g.fill(); g.strokeStyle = '#ffd23f'; g.lineWidth = 8; g.stroke();
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; fitFont(g, tr('youSign'), 900, 62, 210); g.fillText(tr('youSign'), 128, 56);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false })); tag.renderOrder = 15;
  h0.tagW = h0.wid * 0.5; tag.scale.set(h0.tagW, h0.tagW * 104 / 256, 1); tag.position.set(-h0.wid * 0.08, 95 * k + L.hgt * 0.12, 1); h0.g.add(tag); h0.tag = tag;
}
}
// stretch every track's run from the left edge of the screen to the right edge (each tier is at its own distance)
function placeRuns() {
  // fit the whole stand inside the screen width at the nearest track; farther tracks look shorter, as they should
  const tf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
  const d0 = camera.position.z - (tierZ(0) + TRACK_D / 2);
  buildArena(camera.aspect < 1, Math.round(d0 * tf * 0.97));
  horses.forEach(h => { h.x0 = START_X - h.wid * 0.46; h.x1 = FIN_X - h.wid * 0.46; h.g.position.x = horseX(h, h.shown); });
}
buildArena(window.innerHeight > window.innerWidth);
function horseX(h, steps) { return h.x0 + (h.x1 - h.x0) * Math.min(1, steps / STEPS); }

// ------------------------------------------------------------------ ball
const ballMat = new THREE.MeshPhysicalMaterial({ color: 0xb8ad98, roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.25, envMapIntensity: 0.6 });
const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 32, 20), ballMat); ballMesh.castShadow = true; scene.add(ballMesh);
const shadowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(0,0,0,.55)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(BALL_R * 3, BALL_R * 3), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
shadow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), N); scene.add(shadow);
const ball = { x: 0, y: START_Y, vx: 0, vy: 0, state: 'ready', t: 0, hole: null, sink: 0, spin: new THREE.Quaternion() };

// ------------------------------------------------------------------ camera: a person standing at the lane
const EYE = new THREE.Vector3(0, FLOOR_Y + 165, 58);
function fitCamera() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); bloom.resolution.set(w / 2, h / 2); fitBg();
  const portrait = h > w; buildArena(portrait);
  // look down enough to see the ball at your hand, up enough to see the top track's horse
  const lo = lanePos(0, -4, 0), hi = new THREE.Vector3(0, tierY(TIERS - 1) + 215 * L.hgt / 150, tierZ(TIERS - 1));
  const topM = portrait ? 0.78 : 0.84, botM = 0.95;
  // a wide lens stretches the ball into an egg at the bottom of the screen, so step back from the lane
  // (same eye height) until a normal lens fits the ball at your hand and the top horse
  const MAXF = portrait ? 58 : 50;
  let best = null;
  for (let ez = 58; ez <= 900 && !(best && best.f <= MAXF); ez += 10) {
    EYE.z = ez;
    const el = p => Math.atan2(p.y - EYE.y, EYE.z - p.z);
    const bot = el(lo), top = el(hi);
    best = null;
    for (let f = 30; f <= 100 && !best; f += 0.5) {
      const tf = Math.tan(THREE.MathUtils.degToRad(f / 2));
      for (let p = -60; p <= 10; p += 0.25) {
        const pr = THREE.MathUtils.degToRad(p);
        if (Math.tan(bot - pr) / tf >= -botM && Math.tan(top - pr) / tf <= topM) { best = { f, p }; break; }
      }
    }
  }
  best = best || { f: 80, p: -25 };
  camera.fov = best.f; camera.updateProjectionMatrix();
  camera.position.copy(EYE); camera.rotation.set(THREE.MathUtils.degToRad(best.p), 0, 0, 'YXZ');
  placeRuns();
}
window.addEventListener('resize', fitCamera); fitCamera();

// ------------------------------------------------------------------ game state
const $ = id => document.getElementById(id);
let level = 'normal';
let seedStr = 'race:' + Date.now();
let G = null; // current race
let paused = false;
function newRace() {
  const L = LEVELS[level]; const rnd = mulberry(hashStr(seedStr + ':' + level));
  // pre-roll every rival's rolls for the race so a seed is always the same race
  const plan = [];
  for (let r = 1; r < 6; r++) {
    let t = 0.6 + rnd() * 1.2; let s = 0; const rolls = [];
    while (s < STEPS && rolls.length < 200) {
      const x = rnd(); let st = 0, acc = 0;
      for (let k = 0; k < 4; k++) { acc += L.p[k]; if (x < acc) { st = k; break; } }
      if (st > 0 && rnd() < 0.08) st += 1; // lucky hole
      s += st; rolls.push({ t, st });
      t += L.roll * (0.75 + rnd() * 0.5);
    }
    plan.push(rolls);
  }
  G = { misses: 0, state: 'countdown', t: -3.2, clock: 0, plan, idx: [0, 0, 0, 0, 0, 0], streak: 0, hot: false, rolls: 0, holes: 0, result: null, lucky: 0, luckyT: 0, cd: 4,
    rivalClock: 0, rivalTarget: 0, leader: -1, leadT: -9 };
  horses.forEach(h => { h.steps = 0; h.shown = 0; });
  ball.state = 'ready'; ball.x = 0; ball.y = START_Y; ball.vx = ball.vy = 0;
  updateHud(); setStreak();
  pickLucky(rnd);
  bulbMode = S.motion ? 'steady' : 'slow';
}
function pickLucky(rnd = Math.random) { let k; do { k = Math.floor(rnd() * HOLES.length); } while (G && k === G.lucky && HOLES.length > 1); if (G) { G.lucky = k; G.luckyT = 5.5; } }
function place() { const me = horses[0].steps; return 1 + horses.slice(1).filter(h => h.steps > me).length; }
const ord = n => D().ord(n);
const hudPlace = n => I18N.lang === 'he' ? 'מקום ' + n : ord(n);
function fmt(t) { const m = Math.floor(t / 60), s = t - m * 60; return (m ? m + ':' + (s < 10 ? '0' : '') : '') + s.toFixed(1) + (m ? '' : (I18N.lang === 'he' ? ' שנ׳' : 's')); }
function updateHud() {
  $('time').textContent = fmt(Math.max(0, G ? G.clock : 0));
  $('place').textContent = G && G.state !== 'countdown' ? hudPlace(place()) : '–';
  $('steps').textContent = `${horses[0].steps}/${STEPS}`;
}
function setStreak() {
  const el = $('streak'); if (!G) { el.innerHTML = ''; return; } const n = G.hot ? 3 : G.streak;
  el.innerHTML = '🔥 ' + [0, 1, 2].map(i => `<i class="${i < n ? 'on' : ''}"></i>`).join('') + (G.hot ? `<b>${tr('hotNext')}</b>` : `<span>${tr('hot')}</span>`);
  el.classList.toggle('hot', G.hot);
}
// ---- screen reader announcements (polite: race news, assertive: start/finish)
let srFlip = false;
function announce(text, urgent = false) {
  const el = $(urgent ? 'srA' : 'sr'); srFlip = !srFlip;
  el.textContent = text + (srFlip ? '​' : ''); // a changed string is always read, even when the words repeat
}
function standings() {
  const others = horses.slice(1).map((h, i) => ({ n: hName(i + 1), s: h.steps })).sort((a, b) => b.s - a.s).map(o => `${o.n} ${o.s}`).join(', ');
  return tr('srStandings', { t: fmt(G ? G.clock : 0), s: horses[0].steps, p: ord(place()), others });
}
function readRace() { if (G) announce(standings()); }
// ---- captions for the race caller
import { VOICE_SEGS } from './samples.js';
let capTimer = 0;
function callLine(i, opts) {
  if (!A.call(i, opts)) return false;
  if (S.captions) { const c = $('caption'); c.innerHTML = ''; const b = document.createElement('b'); b.textContent = tr('captionCaller') + ': '; c.append(b, D().calls[i] || ''); c.classList.add('show'); const [a, z] = VOICE_SEGS[i]; capTimer = (z - a) + 1.2; }
  return true;
}
let msgTimer = 0;
function say(text, cls = '', dur = 1.1) { const m = $('msg'); m.textContent = text; m.className = 'show ' + cls; msgTimer = dur; }
function floatText(text, x, y, col) {
  const d = document.createElement('div'); d.className = 'float'; d.setAttribute('aria-hidden', 'true'); d.textContent = text; d.style.color = col;
  d.style.left = x + 'px'; d.style.top = y + 'px'; document.body.appendChild(d); setTimeout(() => d.remove(), 1400);
}
function screenOf(v) { const q = v.clone().project(camera); return [(q.x + 1) / 2 * window.innerWidth, (1 - q.y) / 2 * window.innerHeight]; }

function award(h) {
  let st = h.steps; const lucky = HOLES.indexOf(h) === G.lucky; let doubled = false;
  if (lucky) st += 1;
  let txt = `+${st}`;
  if (G.hot) { st *= 2; txt = `+${st} ×2!`; G.hot = false; G.streak = 0; doubled = true; }
  else { G.streak++; if (G.streak >= 3) { G.hot = true; G.streak = 0; A.streak(); setTimeout(() => { say(tr('hotStreak'), 'gold'); announce(tr('srStreak')); }, 250); setTimeout(() => callLine(12, { force: true }), 700); } }
  setStreak();
  G.holes++;
  horses[0].steps = Math.min(STEPS, horses[0].steps + st);
  A.plunk(st); setTimeout(() => A.hoof(Math.min(3, st)), 250);
  G.misses = 0; A.cheerAt(h.x / HALF * 0.8, st >= 3);
  if (h.steps === 3) setTimeout(() => callLine(11), 500);
  h.flashT = 0.6;
  const [sx, sy] = screenOf(lanePos(h.x, h.y, 4)); floatText(txt + (lucky ? ' ' + tr('lucky') : ''), sx, sy, lucky ? '#ffe14a' : '#fff');
  if (lucky) pickLucky();
  announce(tr('srHole', { hole: D().holeName[h.name], n: st, lucky: lucky ? tr('srLuckyBit') : '', double: doubled ? tr('srDoubleBit') : '', s: horses[0].steps, p: ord(place()) }));
  if (horses[0].steps >= STEPS) finish(true);
  updateHud();
}
function miss() {
  if (G.streak || G.hot) { G.streak = 0; } setStreak(); G.misses = (G.misses || 0) + 1; A.groanAt((Math.random() - 0.5) * 1.2);
  if (G.misses >= 3) { if (callLine(13)) G.misses = 0; }
  announce(tr('srMiss', { s: horses[0].steps, p: ord(place()) }));
}

function commentary(dt) {
  G.cmT = (G.cmT || 0) - dt; if (G.cmT > 0) return; G.cmT = 0.5;
  const me = horses[0].steps, best = Math.max(...horses.slice(1).map(h => h.steps));
  const top = Math.max(me, best);
  A.crowdLevel(Math.min(1, top / STEPS * 1.1));
  // tell a screen reader user when a new rival takes the lead (not every hoof step)
  if (best > me && best > 0) { const li = 1 + horses.slice(1).findIndex(h => h.steps === best); if (li !== G.leader && G.clock - G.leadT > 3) { G.leader = li; G.leadT = G.clock; announce(tr('srRivalLead', { n: hName(li), s: best })); } }
  else G.leader = -1;
  if (G.clock < 4) { if (G.clock > 2 && !G.saidGo) { G.saidGo = true; callLine(1); } return; }
  if (STEPS - me <= 2 && !G.saidOne) { if (callLine(15, { force: true })) G.saidOne = true; return; }
  if (top >= STEPS - 4 && !G.saidStretch) { if (callLine(14)) G.saidStretch = true; return; }
  const gap = best - me, pl = place();
  const pick = a => a[Math.floor(Math.random() * a.length)];
  if (pl === 6 && G.clock > 8) callLine(5, { gap: 7 });
  else if (gap >= 3) callLine(pick([2, 3, 4]), { gap: 6 });
  else if (me - best >= 2) callLine(pick([6, 7, 8]), { gap: 7 });
  else if (Math.abs(gap) <= 1 && top >= 6) callLine(pick([9, 10]), { gap: 9 });
}
function finish(won, winner) {
  if (G.state !== 'race') return;
  G.state = 'over'; G.result = { won, time: G.clock, place: won ? 1 : place(), winner };
  bulbMode = S.motion ? 'steady' : 'flash'; A.roll(0, false); hideAim(); $('help').style.opacity = 0; $('pauseBtn').hidden = true; wake(false);
  if (won) { A.cheer(); A.roar(); callLine(16, { force: true }); say(tr('youWin'), 'gold big', 2.2); announce(tr('srWon', { t: fmt(G.clock) }), true); }
  else { A.sad(); A.groanAt(0); callLine(17, { force: true }); say(tr('wins', { n: hName(winner) }), '', 2.2); announce(tr('srLost', { n: hName(winner), p: ord(G.result.place) }), true); }
  setTimeout(() => A.crowdHush(), 4000);
  setTimeout(showResult, 1900);
}
function showResult() {
  const r = G.result; const el = $('result');
  const ro = $('rosette'); ro.src = rosetteUrl; ro.style.display = r.won ? 'block' : 'none';
  const lv = tr(level);
  $('resTitle').textContent = r.won ? tr('wonTitle') : tr('lostTitle', { n: hName(r.winner) });
  el.querySelector('.big').textContent = r.won ? fmt(r.time) : tr('cameN', { p: ord(r.place) });
  let sub = r.won ? tr('wonSub', { lv, h: G.holes, r: G.rolls }) : tr('lostSub', { lv, s: STEPS - horses[0].steps });
  try { const k = 'derby_best_' + level; const b = +localStorage.getItem(k) || 0; if (r.won && (!b || r.time < b)) { localStorage.setItem(k, r.time); sub += ' · ' + tr('newBest'); } } catch (e) {}
  el.querySelector('.sub').textContent = sub;
  openDlg(el, $('again'));
}

// ------------------------------------------------------------------ input (drag the ball, flick it up)
const ray = new THREE.Raycaster(); const plane = new THREE.Plane(); const tmp = new THREE.Vector3();
function pointerLane(e) {
  const x = (e.clientX / window.innerWidth) * 2 - 1, y = -(e.clientY / window.innerHeight) * 2 + 1;
  ray.setFromCamera({ x, y }, camera);
  plane.setFromNormalAndCoplanarPoint(N, lanePos(0, 0, BALL_R));
  if (!ray.ray.intersectPlane(plane, tmp)) return null;
  return { x: tmp.x, y: tmp.clone().sub(lanePos(0, 0, BALL_R)).dot(U) };
}
let drag = null;
// slingshot: touch anywhere low on the screen, pull DOWN, aim sideways, let go
// full power always fits between the finger and the bottom of the screen (an edge swipe makes phones leave the page)
const MAX_ANG = THREE.MathUtils.degToRad(22);
function aimOf(e) {
  const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
  const f = THREE.MathUtils.clamp(dy / drag.full, 0, 1);
  const ang = THREE.MathUtils.clamp(Math.atan2(-dx, Math.max(30, dy)), -MAX_ANG, MAX_ANG);
  const sp = 60 + f * 250;
  return { f, ang, vx: Math.sin(ang) * sp, vy: Math.cos(ang) * sp };
}
// aim arrow on the lane
const aimGrp = new THREE.Group(); scene.add(aimGrp); aimGrp.visible = false;
// drawn on top of everything (the hump used to swallow a long arrow) with a dark outline so it shows on the orange wood
const aimMat = new THREE.MeshBasicMaterial({ color: 0x5cff7a, transparent: true, opacity: 1, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false });
const aimEdge = new THREE.MeshBasicMaterial({ color: 0x140404, transparent: true, opacity: 0.9, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
const headShape = new THREE.Shape(); headShape.moveTo(-4.5, 0); headShape.lineTo(4.5, 0); headShape.lineTo(0, 7); headShape.lineTo(-4.5, 0);
const shaftE = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 1), aimEdge); shaftE.renderOrder = 20; aimGrp.add(shaftE);
const headE = new THREE.Mesh(new THREE.ShapeGeometry(headShape), aimEdge); headE.scale.set(1.6, 1.6, 1); headE.renderOrder = 20; aimGrp.add(headE);
const shaft = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1), aimMat); shaft.renderOrder = 21; aimGrp.add(shaft);
const head = new THREE.Mesh(new THREE.ShapeGeometry(headShape), aimMat); head.renderOrder = 21; aimGrp.add(head);
const landRing = new THREE.Mesh(new THREE.RingGeometry(3.2, 4.4, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false }));
scene.add(landRing); landRing.visible = false;
function showAim(a) {
  aimGrp.visible = true;
  const len = 8 + a.f * 34;
  // build arrow in lane coords: origin at ball, pointing along angle
  const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), U, N);
  aimGrp.position.copy(lanePos(ball.x, ball.y + BALL_R + 1, 0.4));
  aimGrp.quaternion.setFromRotationMatrix(basis).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -a.ang));
  shaft.scale.y = len; shaft.position.set(0, len / 2, 0); head.position.set(0, len, 0);
  shaftE.scale.y = len + 1; shaftE.position.set(0, len / 2 - 1, 0); headE.position.set(0, len - 2.4, 0);
  aimMat.color.setHSL(0.33 - a.f * 0.33, 1, 0.55 - a.f * 0.05); // green -> yellow -> red
  $('power').style.opacity = 1; $('power').firstElementChild.style.width = Math.round(a.f * 100) + '%';
  if (level === 'easy' || S.hint) { // where the ball will turn round
    const t = a.vy / SLOPE_A; const y = ball.y + a.vy * a.vy / (2 * SLOPE_A), x = THREE.MathUtils.clamp(ball.x + a.vx * t, -HALF + 3, HALF - 3);
    landRing.visible = y < LANE_L; landRing.position.copy(lanePos(x, Math.min(y, LANE_L - 3), humpH(y) + 0.3)); landRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), N);
  }
}
function hideAim() { aimGrp.visible = false; landRing.visible = false; $('power').style.opacity = 0; }
const canRoll = () => G && G.state === 'race' && !paused && ball.state === 'ready';
canvas.addEventListener('pointerdown', e => {
  A.unlockAll();
  if (S.ctl === 'switch') { if (canRoll()) { e.preventDefault(); switchPress(); } return; } // one-button mode: a tap anywhere is the button
  if (!canRoll() || drag) return;
  kbActive = false;
  drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, a: null, full: THREE.MathUtils.clamp(window.innerHeight - e.clientY - 60, 70, 170) };
  try { canvas.setPointerCapture(e.pointerId); } catch (er) {}
  hint(false);
});
canvas.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  drag.a = aimOf(e);
  ball.y = START_Y - drag.a.f * 5; // ball draws back a little
  showAim(drag.a);
});
function release(v) {
  drag = null; hideAim(); ball.y = START_Y;
  ball.vx = v.vx; ball.vy = v.vy; ball.state = 'rolling'; ball.still = 0; G.rolls++; A.flick();
}
const endDrag = e => {
  if (!drag || e.pointerId !== drag.id) return;
  const a = drag.a; drag = null;
  if (!a || a.f < 0.06) { hideAim(); ball.y = START_Y; return; } // a tap or tiny pull: nothing happens
  release(a);
};
canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag); // a cancelled pull still rolls
document.addEventListener('touchmove', e => { if (e.target === canvas) e.preventDefault(); }, { passive: false });
document.addEventListener('touchstart', e => { if (e.target === canvas) e.preventDefault(); }, { passive: false });
let hintOn = false;
function hint(on) { hintOn = on && S.ctl === 'drag' && !kbActive; $('hand').style.display = hintOn ? 'block' : 'none'; }

// ---- keyboard: arrows aim and set power, Enter or Space rolls
const KB = { ang: 0, f: 0.5 };
let kbActive = false, aimSayT = 0;
const ANG_STEP = THREE.MathUtils.degToRad(2);
function aimFrom(ang, f) { const sp = 60 + f * 250; return { f, ang, vx: Math.sin(ang) * sp, vy: Math.cos(ang) * sp }; }
function kbShow() { if (canRoll()) showAim(aimFrom(KB.ang, KB.f)); }
function aimWords(ang, f) {
  const d = Math.round(THREE.MathUtils.radToDeg(Math.abs(ang)));
  const a = d === 0 ? tr('srAimCentre') : tr(ang < 0 ? 'srAimLeft' : 'srAimRight', { d });
  return tr('srAim', { a, f: Math.round(f * 100) });
}
function sayAim() { clearTimeout(aimSayT); aimSayT = setTimeout(() => announce(aimWords(KB.ang, KB.f)), 450); }
// ---- one button (switch access): the arrow swings by itself, press to stop it, then press again on the power you want
const SW = { phase: 'idle', t: 0, ang: 0, f: 0 };
const tri = x => { const u = x % 2; return u < 1 ? u : 2 - u; };
function switchPress() {
  if (!canRoll()) return;
  if (SW.phase !== 'power') { SW.phase = 'power'; SW.t = 0; announce(tr('helpSwitchPower')); setHelp(); }
  else { SW.phase = 'idle'; release(aimFrom(SW.ang, Math.max(0.08, SW.f))); setHelp(); }
}
function stepSwitch(dt) {
  if (S.ctl !== 'switch' || !canRoll()) { if (SW.phase !== 'idle' && !canRoll()) SW.phase = 'idle'; return; }
  if (SW.phase === 'idle') { SW.phase = 'aim'; SW.t = 0.5; setHelp(); }
  SW.t += dt * S.sweep;
  if (SW.phase === 'aim') { SW.ang = (tri(SW.t / 1.6) * 2 - 1) * MAX_ANG; SW.f = 0.5; }
  else SW.f = 0.05 + tri(SW.t / 1.3) * 0.95;
  showAim(aimFrom(SW.ang, SW.f));
}
function setHelp() {
  const el = $('help'); if (!G || G.state !== 'race') { el.style.opacity = 0; return; }
  el.textContent = S.ctl === 'switch' ? tr(SW.phase === 'power' ? 'helpSwitchPower' : 'helpSwitch') : kbActive ? tr('helpKeys') : tr('help');
  el.style.opacity = 1;
}
const openDialog = () => document.querySelector('dialog[open]');
window.addEventListener('keydown', e => {
  if (openDialog() || !G || $('start').classList.contains('show')) return; // menus and dialogs use normal Tab / Enter
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key;
  if (k === 'p' || k === 'P' || k === 'Escape') { if (G.state === 'race' || G.state === 'countdown') { e.preventDefault(); pause(); } return; }
  if (k === 'r' || k === 'R') { e.preventDefault(); readRace(); return; }
  if (S.ctl === 'switch') { if (k !== 'Tab' && k !== 'Shift' && !e.repeat) { e.preventDefault(); A.unlockAll(); switchPress(); } return; }
  const aimKeys = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  if (aimKeys[k]) {
    e.preventDefault(); A.unlockAll(); kbActive = true; hint(false); setHelp();
    const [da, df] = aimKeys[k];
    KB.ang = THREE.MathUtils.clamp(KB.ang + da * ANG_STEP, -MAX_ANG, MAX_ANG);
    KB.f = THREE.MathUtils.clamp(Math.round((KB.f + df * 0.05) * 100) / 100, 0.1, 1);
    kbShow(); sayAim(); return;
  }
  if (k === 'Enter' || k === ' ') {
    e.preventDefault(); A.unlockAll(); if (e.repeat) return;
    if (canRoll()) { kbActive = true; hint(false); clearTimeout(aimSayT); release(aimFrom(KB.ang, KB.f)); }
  }
});
function onBallReady() {
  if (!G || G.state !== 'race') return;
  if (S.relaxed) G.rivalTarget += LEVELS[level].roll; // relaxed race: rivals only move when you roll
  if (kbActive && S.ctl === 'drag') kbShow();
}

// ------------------------------------------------------------------ physics
function stepBall(dt) {
  if (ball.state === 'sinking') {
    ball.sink += dt; const h = ball.hole;
    ball.x += (h.x - ball.x) * Math.min(1, dt * 18); ball.y += (h.y - ball.y) * Math.min(1, dt * 18);
    if (ball.sink > 0.35) { ball.state = 'gone'; ball.t = 0.35; }
    return;
  }
  if (ball.state === 'gone' || ball.state === 'returning') {
    ball.t -= dt; if (ball.t <= 0) { ball.state = 'ready'; ball.x = 0; ball.y = START_Y; ball.vx = ball.vy = 0; A.pop(); onBallReady(); }
    return;
  }
  if (ball.state !== 'rolling') return;
  if (Math.hypot(ball.vx, ball.vy) < 8) { ball.still = (ball.still || 0) + dt; if (ball.still > 1.5) { ball.state = 'returning'; ball.t = 0.3; A.gutter(); miss(); return; } } else ball.still = 0;
  const sub = 8, h = dt / sub;
  for (let s = 0; s < sub; s++) {
    let ax = 0, ay = -SLOPE_A + Math.min(-HUMP_G * humpDH(ball.y), SLOPE_A * 0.7);
    const sp = Math.hypot(ball.vx, ball.vy);
    if (sp > 0.01) { ax -= ball.vx / sp * 6; ay -= ball.vy / sp * 6; }
    // holes: rims pull a slow ball in, a fast ball skips over
    for (const hl of HOLES) {
      const dx = hl.x - ball.x, dy = hl.y - ball.y, d = Math.hypot(dx, dy);
      if (d < hl.r) {
        const cap = 44 + hl.r * 5.5; // walk ~73, trot ~70, gallop ~67
        if (d < hl.r - BALL_R * 0.45 && sp < cap) { ball.state = 'sinking'; ball.hole = hl; ball.sink = 0; award(hl); return; }
        if (sp >= 44 + hl.r * 5.5 && d < hl.r - BALL_R * 0.45 && T - (G.gaspT || -9) > 2.5) { G.gaspT = T; A.gaspAt(hl.x / HALF * 0.8); }
        const pull = 900 * (1 - d / hl.r); ax += dx / (d || 1) * pull; ay += dy / (d || 1) * pull;
      }
    }
    ball.vx += ax * h; ball.vy += ay * h;
    ball.vx *= 1 - 0.12 * h; ball.vy *= 1 - 0.04 * h;
    ball.x += ball.vx * h; ball.y += ball.vy * h;
    // walls
    if (ball.x < -HALF + BALL_R) { ball.x = -HALF + BALL_R; if (ball.vx < 0) { if (ball.vx < -25) A.knock(-ball.vx / 200); ball.vx = -ball.vx * 0.45; } }
    if (ball.x > HALF - BALL_R) { ball.x = HALF - BALL_R; if (ball.vx > 0) { if (ball.vx > 25) A.knock(ball.vx / 200); ball.vx = -ball.vx * 0.45; } }
    if (ball.y > LANE_L - BALL_R) { ball.y = LANE_L - BALL_R; if (ball.vy > 0) { A.knock(ball.vy / 180); ball.vy = -ball.vy * 0.35; ball.vx *= 0.8; } }
    if (ball.y < -1 && ball.vy < 0) { ball.state = 'returning'; ball.t = 0.55; A.gutter(); miss(); return; }
  }
}


// ------------------------------------------------------------------ rivals
function stepRivals(dt) {
  if (S.relaxed) G.rivalClock = Math.min(G.rivalTarget, G.rivalClock + dt * 2.5); else { G.rivalClock += dt; G.rivalTarget = G.rivalClock; }
  for (let r = 1; r < 6; r++) {
    const rolls = G.plan[r - 1]; const h = horses[r];
    while (G.idx[r] < rolls.length && rolls[G.idx[r]].t <= G.rivalClock) {
      const st = rolls[G.idx[r]].st; G.idx[r]++;
      if (st > 0) { h.steps = Math.min(STEPS, h.steps + st); A.rivalHoof(); if (h.steps >= STEPS) { finish(false, r); return; } }
    }
  }
}

// ------------------------------------------------------------------ main loop
let last = performance.now(), T = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (paused) { composer.render(); return; } // a paused race stands completely still
  T += dt;
  if (G) {
    if (G.state === 'countdown') {
      G.t += dt;
      const n = Math.ceil(-G.t);
      if (n !== G.cd && n >= 0) { G.cd = n; if (n > 0) { say(String(n), 'big', 0.8); A.beep(false); announce(tr('srCount', { n }), true); } }
      if (G.t >= 0) { G.state = 'race'; say(tr('go'), 'big gold', 0.9); A.beep(true); A.crowdLevel(0.1); setTimeout(() => callLine(0, { force: true }), 300); bulbMode = S.motion ? 'steady' : 'chase'; announce(tr('srGo'), true); setHelp(); hint(true); if (kbActive) kbShow(); }
    } else if (G.state === 'race') {
      G.clock += dt; stepRivals(dt); stepBall(dt); stepSwitch(dt); commentary(dt);
      G.luckyT -= dt; if (G.luckyT <= 0) pickLucky();
      updateHud();
    } else { stepBall(dt); }
  }
  // ball render
  const vis = ball.state !== 'gone' && ball.state !== 'returning';
  ballMesh.visible = shadow.visible = vis;
  if (vis) {
    const sinkH = ball.state === 'sinking' ? -ball.sink * 22 : 0;
    lanePos(ball.x, ball.y, BALL_R + humpH(ball.y) + sinkH, ballMesh.position);
    const sp = Math.hypot(ball.vx, ball.vy);
    if (ball.state === 'rolling' && sp > 0.1) {
      const vel = new THREE.Vector3(ball.vx, 0, 0).addScaledVector(U, ball.vy);
      const axis = N.clone().cross(vel).normalize();
      ballMesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, sp * dt / BALL_R));
    }
    lanePos(ball.x, ball.y, humpH(ball.y) + 0.12, shadow.position); shadow.material.opacity = ball.state === 'sinking' ? 0 : 1;
    A.roll(ball.state === 'rolling' ? sp : 0, ball.state === 'rolling');
  } else A.roll(0, false);
  // holes glow (steady instead of pulsing when motion is reduced)
  HOLES.forEach((h, i) => {
    const lucky = G && G.state === 'race' && i === G.lucky;
    h.glow.material.opacity = lucky ? (S.motion ? 0.8 : 0.55 + 0.4 * Math.sin(T * 9)) : 0;
    h.rim.material = lucky ? goldMat : rimMat;
    h.flashT = Math.max(0, h.flashT - dt); h.flash.material.opacity = S.motion ? 0 : h.flashT / 0.6;
  });
  // horses
  horses.forEach((h, i) => {
    const target = h.steps; const sp = 3.2 * dt;
    const moving = h.shown < target - 0.001;
    if (moving) h.shown = Math.min(target, h.shown + sp);
    h.bob = moving ? h.bob + dt * 14 : h.bob * 0.85;
    h.g.position.x = horseX(h, h.shown);
    if (h.tag) { const q = S.motion ? 1 : 1 + 0.08 * Math.sin(T * 5); h.tag.scale.set(h.tagW * q, h.tagW * q * 104 / 256, 1); }
    h.sp.position.y = h.base + (S.motion ? 0 : Math.sin(T * 1.6 + i) * 3 + (moving ? Math.abs(Math.sin(h.bob)) * h.amp : 0));
    h.sp.rotation.z = moving && !S.motion ? Math.sin(h.bob) * 0.06 : 0;
  });
  updateBulbs(T);
  if (msgTimer > 0) { msgTimer -= dt; if (msgTimer <= 0) $('msg').className = ''; }
  if (capTimer > 0) { capTimer -= dt; if (capTimer <= 0) $('caption').classList.remove('show'); }
  composer.render();
}
requestAnimationFrame(frame);

// ------------------------------------------------------------------ dialogs (native <dialog>: focus stays inside, Esc closes)
const returnTo = new Map();
function openDlg(d, focusEl) {
  returnTo.set(d, document.activeElement);
  if (!d.open) d.showModal();
  (focusEl || d.querySelector('button')).focus();
}
function closeDlg(d) { if (d.open) d.close(); }
document.querySelectorAll('dialog').forEach(d => {
  d.addEventListener('close', () => { const r = returnTo.get(d); returnTo.delete(d); if (d.id === 'pauseDlg') { if (!quitting) resume(); quitting = false; } else if (r && document.contains(r) && !openDialog()) r.focus(); });
  d.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => closeDlg(d)));
});
// result card: Esc means "menu"
$('result').addEventListener('cancel', e => { e.preventDefault(); toMenu(); });

// ------------------------------------------------------------------ pause
let quitting = false;
function pause() {
  if (!G || paused || (G.state !== 'race' && G.state !== 'countdown')) return;
  paused = true; if (drag) { drag = null; hideAim(); ball.y = START_Y; }
  A.roll(0, false); A.musicStop(); A.setActive(false); wake(false);
  announce(tr('srPaused'));
  openDlg($('pauseDlg'), $('resumeBtn'));
}
function resume() {
  if (!paused) return; paused = false; last = performance.now();
  A.setActive(true); if (A.prefs.music) A.musicStart(); wake(true);
  announce(tr('srResumed')); canvas.focus({ preventScroll: true });
  if (kbActive) kbShow();
}
$('pauseBtn').addEventListener('click', pause);
$('resumeBtn').addEventListener('click', () => closeDlg($('pauseDlg')));
$('quitBtn').addEventListener('click', () => { quitting = true; closeDlg($('pauseDlg')); paused = false; A.setActive(true); toMenu(); });
$('pHow').addEventListener('click', () => openDlg($('howDlg')));
$('pSet').addEventListener('click', () => openSettings());

// ------------------------------------------------------------------ menus
function start(lv) {
  level = lv; seedStr = 'race:' + Date.now(); A.unlockAll(); A.setActive(true); if (A.prefs.music) A.musicStart();
  $('start').classList.remove('show'); document.body.classList.remove('menu'); closeDlg($('result'));
  paused = false; SW.phase = 'idle'; hideAim();
  newRace(); A.bugle(); $('pauseBtn').hidden = false; wake(true);
  try { if (!history.state || !history.state.race) history.pushState({ race: 1 }, ''); } catch (e) {}
  canvas.focus({ preventScroll: true });
}
function toMenu() {
  closeDlg($('result')); if (G) G.state = 'over'; G = null; paused = false; hideAim(); hint(false);
  $('help').style.opacity = 0; $('pauseBtn').hidden = true; setStreak(); updateHud(); wake(false); A.crowdHush(); A.musicStop();
  bulbMode = S.motion ? 'steady' : 'slow';
  $('start').classList.add('show'); document.body.classList.add('menu'); paintBest(); $('title').setAttribute('tabindex', '-1'); $('title').focus();
}
document.querySelectorAll('[data-level]').forEach(b => b.addEventListener('click', () => start(b.dataset.level)));
$('again').addEventListener('click', () => start(level));
$('menu').addEventListener('click', toMenu);
// the phone's Back button pauses a race instead of leaving the app
window.addEventListener('popstate', () => {
  if (G && (G.state === 'race' || G.state === 'countdown')) { if (!paused) pause(); try { history.pushState({ race: 1 }, ''); } catch (e) {} }
  else if (!$('start').classList.contains('show')) toMenu();
});
// leaving the app (switching apps, locking the phone) pauses the race and silences it
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (G && (G.state === 'race' || G.state === 'countdown')) pause(); else { A.musicStop(); A.setActive(false); } }
  else if (!paused) A.setActive(true);
});
// keep the screen awake during a race
let wakeLock = null;
async function wake(on) {
  try { if (on && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } else if (!on && wakeLock) { wakeLock.release(); wakeLock = null; } } catch (e) { wakeLock = null; }
}

// ---- sound buttons
$('snd').addEventListener('click', () => { A.unlockAll(); A.setSound(!A.prefs.sound); paintSnd(); });
$('mus').addEventListener('click', () => { A.unlockAll(); const on = !A.prefs.music; A.setMusic(on); if (on && G && !paused) A.musicStart(); paintSnd(); });
function paintSnd() {
  $('snd').textContent = A.prefs.sound ? '🔊' : '🔇'; $('snd').setAttribute('aria-pressed', String(A.prefs.sound));
  $('mus').setAttribute('aria-pressed', String(A.prefs.music));
}

// ---- How to play
$('howBtn').addEventListener('click', () => openDlg($('howDlg')));
function paintHow() { const ol = $('howList'); ol.innerHTML = ''; for (const s of D().how) { const li = document.createElement('li'); li.textContent = s; ol.append(li); } }

// ---- Settings
function fillOpts() {
  document.querySelectorAll('input[name=lang]').forEach(r => { r.checked = r.value === I18N.lang; });
  document.querySelectorAll('input[name=ctl]').forEach(r => { r.checked = r.value === S.ctl; });
  $('sweep').value = String(S.sweep);
  $('optRelaxed').checked = S.relaxed; $('optCaptions').checked = S.captions; $('optMotion').checked = S.motion; $('optBig').checked = S.big; $('optHint').checked = S.hint;
  $('optSound').checked = A.prefs.sound; $('optMusic').checked = A.prefs.music;
}
function openSettings() { fillOpts(); openDlg($('setDlg')); }
// accessibility: icon on the opening screen, entry in Settings and in the pause menu (a race stays paused while it is open)
function openA11y() {
  fillOpts();
  const inRace = !!(G && (G.state === 'race' || G.state === 'countdown'));
  const a = $('a11yStmt'); a.href = 'accessibility.html?lang=' + I18N.lang;
  if (inRace) { a.target = '_blank'; a.rel = 'noopener'; } else { a.removeAttribute('target'); a.removeAttribute('rel'); }
  openDlg($('a11yDlg'), $('a11yTitle'));
}
$('a11yBtn').addEventListener('click', openA11y);
$('pA11y').addEventListener('click', openA11y);
$('sA11y').addEventListener('click', openA11y);
$('setBtn').addEventListener('click', openSettings);
const onOpt = e => {
  const el = e.target;
  if (el.name === 'lang') { changeLang(el.value); return; }
  if (el.name === 'ctl') { S.ctl = el.value; SW.phase = 'idle'; hideAim(); setHelp(); }
  if (el.id === 'sweep') S.sweep = +el.value;
  if (el.id === 'optRelaxed') { S.relaxed = el.checked; if (G) G.rivalTarget = G.rivalClock; }
  if (el.id === 'optCaptions') S.captions = el.checked;
  if (el.id === 'optMotion') { S.motion = el.checked; if (bulbMode !== 'flash') bulbMode = S.motion ? 'steady' : (G ? 'chase' : 'slow'); }
  if (el.id === 'optBig') S.big = el.checked;
  if (el.id === 'optHint') S.hint = el.checked;
  if (el.id === 'optSound') { A.unlockAll(); A.setSound(el.checked); paintSnd(); }
  if (el.id === 'optMusic') { A.unlockAll(); A.setMusic(el.checked); paintSnd(); }
  saveS(); applyS();
};
$('setDlg').addEventListener('change', onOpt); $('a11yDlg').addEventListener('change', onOpt);

// ---- language
function paintBest() {
  try { for (const k of Object.keys(LEVELS)) { const b = +localStorage.getItem('derby_best_' + k); const el = document.querySelector(`[data-level=${k}] small`); if (el) el.textContent = b ? tr('best', { t: fmt(b) }) : ''; } } catch (e) {}
}
function paintTexts() {
  applyDoc();
  const other = I18N.lang === 'he' ? 'en' : 'he';
  const lb = $('langBtn'); lb.textContent = tr('langSwitch'); lb.lang = other; lb.setAttribute('aria-label', tr('langSwitchLabel'));
  canvas.setAttribute('aria-label', tr('canvasLabel') + ' ' + tr('helpKeys') + '. ' + tr('standingsKey') + '.');
  $('appLink').href = 'install.html?lang=' + I18N.lang; $('a11yLink').href = 'accessibility.html?lang=' + I18N.lang; $('privLink').href = 'privacy.html?lang=' + I18N.lang;
  paintHow(); paintBest(); paintSnd(); setStreak(); updateHud(); setHelp();
  if (G && G.state === 'over' && $('result').open) showResult();
}
function changeLang(l) {
  setLang(l); paintTexts();
  L = null; fitCamera(); repaints.forEach(f => f()); // repaint the words inside the 3D scene
}
$('langBtn').addEventListener('click', () => changeLang(I18N.lang === 'he' ? 'en' : 'he'));
paintTexts();

// ------------------------------------------------------------------ installable app
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('installBtn').hidden = false; });
$('installBtn').addEventListener('click', async () => { if (!installEvt) return; installEvt.prompt(); try { await installEvt.userChoice; } catch (e) {} installEvt = null; $('installBtn').hidden = true; });
window.addEventListener('appinstalled', () => { $('installBtn').hidden = true; });
{
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (ios && !standalone) $('iosTip').hidden = false;
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').then(reg => {
    const ready = w => { if (w && navigator.serviceWorker.controller) { $('update').classList.add('show'); $('reloadBtn').onclick = () => w.postMessage('skip'); } };
    if (reg.waiting) ready(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; w && w.addEventListener('statechange', () => { if (w.state === 'installed') ready(w); }); });
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloaded || !$('update').classList.contains('show')) return; reloaded = true; location.reload(); });
}

$('hero').style.backgroundImage = `url(${bannerUrl})`; $('sign').style.backgroundImage = `url(${signUrl})`;
$('loading').remove();
window.__derby = { ball, horses, get G() { return G; }, get paused() { return paused; }, start, HOLES, S, release: (vx, vy) => { if (ball.state === 'ready') { drag = null; release({ vx, vy }); } }, camera, changeLang, win: () => { horses[0].steps = STEPS - 1; award(HOLES[3]); } };
// keep the hand hint on the ball
setInterval(() => { if (!hintOn) return; const [x, y] = screenOf(lanePos(ball.x, ball.y, BALL_R)); const h = $('hand'); h.style.left = x + 'px'; h.style.top = y + 'px'; }, 100);
