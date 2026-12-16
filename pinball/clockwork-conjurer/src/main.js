// THE CLOCKWORK CONJURER — browser entry: renderer, 1200 Hz loop, input, HUD glue.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import * as L from './layout.js';
import { Table, DT, setLevel, LEVEL_CLOCK } from './physics.js';
import { Game } from './rules.js';
import { World } from './world.js';
import { CameraRig } from './camera.js';
import { Audio } from './audio.js';
import { Sound, LINE_OF } from './sound.js';
import { Hud } from './hud.js';
import { Bot } from './bot.js';
import { runBench } from './bench.js';
import { CHAPTERS, ROMAN, FIRST_LINE, DONE_LINE, POTION_COLOURS, SHOT_NAMES, HEAD_SPINS } from './story.js';

const Q = new URLSearchParams(location.search);
const HQ = Q.has('hq');

// ------------------------------------------------------------------ Puzzle Break
// The app opens the table in a frame with ?level=easy|normal|hard: the level sets the slope.
// The table tells the app when a game starts and ends, and when the player wants to leave.
const LEVEL = ['easy', 'normal', 'hard'].includes(Q.get('level')) ? Q.get('level') : 'normal';
setLevel(LEVEL);
const FRAMED = (() => { try { return window.parent !== window; } catch { return true; } })();
function tellApp(msg) {
  if (!FRAMED) return;
  try { window.parent.postMessage({ source: 'clockwork-conjurer', table: 'clockwork', level: LEVEL, ...msg }, location.origin === 'null' ? '*' : location.origin); } catch { /* no app */ }
}
const HI_KEY = LEVEL === 'normal' ? 'cc_hi' : 'cc_hi_' + LEVEL;

// ------------------------------------------------------------------ setup
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
const maxRatio = HQ ? Math.min(window.devicePixelRatio || 1, 2) : Math.min(window.devicePixelRatio || 1, 1.5);
let pixelRatio = maxRatio, ratioCap = maxRatio;   // full sharpness first; a slow machine steps down (and never back above a level that was too slow)
renderer.setPixelRatio(pixelRatio);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;   // (Noam 2026-12-07 on full quality: "somewhat too bright"; was 1.2)
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;   // (soft PCF cost a lot more per pixel)
renderer.shadowMap.autoUpdate = false;
document.body.prepend(renderer.domElement);

const table = new Table();
const game = new Game(table, { clock: LEVEL_CLOCK[LEVEL] });
const world = new World(renderer, table);
const camera = new THREE.PerspectiveCamera(44, 1, 5, 12000);
camera.layers.enable(2);   // the dragon (kept out of the ball's mirror)
const rig = new CameraRig(camera, world);
const audio = new Audio();
const hud = new Hud();

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(world.scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.5, 0.88);
composer.addPass(bloom);
composer.addPass(new OutputPass());

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  composer.setPixelRatio(pixelRatio);
  world.setDragonPose(w < h);
  rig.fit(w, h);
  world.fx.setScale((h * pixelRatio) / (2 * Math.tan((camera.fov * Math.PI) / 360)));
}
window.addEventListener('resize', resize);
resize();
world.onDragon = resize;   // re-frame once the dragon has arrived

// which graphics chip draws the game (shown with the frame rate: I)
const gpu = (() => {
  const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
  return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '');
})();
const softwareGL = /swiftshader|basic render|llvmpipe|software/i.test(gpu);
// Without its graphics chip the browser draws with the processor, many times slower: say so
// on the start card, since no setting in the game can make up for it.
if (softwareGL) {
  const n = document.createElement('p');
  n.className = 'gpuwarn';
  n.textContent = 'This browser is drawing without your graphics chip, so the game will be slow. In Chrome: Settings → System → turn on "Use graphics acceleration when available" and restart Chrome. If it is already on, update the computer\'s graphics driver.';
  n.style.cssText = 'color:#ffb070;font-size:13px;max-width:34em;margin:8px auto 0';
  document.querySelector('#startCard .box')?.append(n);
}
// Lite scene for slow graphics chips (see World.setLite). Remembered on this device;
// ?lite forces it, ?full forgets it.
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* storage blocked */ } } };
if (Q.has('full')) store.set('cc-lite', null);
const sound = new Sound(audio, store);   // the recorded voices, effects and music (Stage D)
let BENCH = Q.has('bench');   // speed test (bench.js): measures the full picture, so never lite
let wantLite = !BENCH && !Q.has('full') && (Q.has('lite') || store.get('cc-lite') === gpu);   // (remembered per graphics chip: a fixed driver starts full again)

// ------------------------------------------------------------------ game state
// Story progress is saved on this device; Arcade saves nothing.
const loadStory = () => { try { const v = JSON.parse(store.get('cc-story')); if (v && Array.isArray(v.pages)) return v; } catch { /* none yet */ } return { chapter: 0, pages: [], done: false }; };
let story = loadStory();
let playMode = store.get('cc-mode') === 'arcade' ? 'arcade' : 'story';
const saveStory = () => store.set('cc-story', JSON.stringify(story));
function storyLine() {
  const found = story.pages.filter(Boolean).length;
  if (story.done && story.chapter === 0) return `Story complete: all eight pages found. Story mode plays it again from chapter I.`;
  const next = story.chapter >= 8 ? 'the finale, THE STILLSTORM' : `chapter ${ROMAN[story.chapter]}, ${CHAPTERS[story.chapter].title}`;
  return found || story.chapter ? `Next: ${next} · ${found} of 8 pages found` : 'A new story: the workshop is silent.';
}
function showProgress() {
  document.getElementById('storyProg').textContent = storyLine();
  document.getElementById('storyBtn').textContent = story.chapter || story.pages.some(Boolean) ? 'CONTINUE STORY' : 'STORY';
  document.getElementById('overProg').textContent = playMode === 'story' ? storyLine() : 'Arcade · chapter ' + ROMAN[Math.min(7, game.chapter)] + (game.lap ? ' · lap ' + (game.lap + 1) : '');
  paintPicker();
}
// Story: any chapter reached so far can be played again from the start screen (the finale too once
// reached; every chapter once the story is complete). The saved checkpoint never goes back.
function paintPicker() {
  const pick = document.getElementById('chapPick'), row = pick.querySelector('div');
  const n = story.done ? 9 : Math.min(8, story.chapter) + 1;
  pick.classList.toggle('on', n > 1);
  row.textContent = '';
  for (let i = 0; i < n; i++) {
    const b = document.createElement('button');
    b.textContent = i < 8 ? ROMAN[i] : 'FINALE';
    b.title = i < 8 ? CHAPTERS[i].title : 'THE STILLSTORM';
    if (i === Math.min(8, story.chapter) && !(story.done && story.chapter === 0)) b.classList.add('cur');
    b.addEventListener('click', (e) => { e.stopPropagation(); startGame('story', i); });
    row.append(b);
  }
}
let mode = 'attract';             // attract | play | over
let bot = new Bot(table, Math.random, { miss: 0.08, gauntlet: 0.8 });
let overT = 0;

function startGame(m = playMode, at = null) {
  playMode = m; store.set('cc-mode', m);
  audio.start(); sound.attach();
  mode = 'play'; bot = null; introT = 0;
  table.setFlip('left', false); table.setFlip('right', false); // the attract bot may have left one up
  applyFlips();
  table.deckTime = 0;
  game.start(m === 'story' ? { mode: 'story', chapter: at ?? story.chapter, pages: story.pages } : { mode: 'arcade' });
  hud.setPages(game.pages, game.chapter);
  const ch = game.current();
  hud.banner(ch.finale ? 'THE STILLSTORM' : 'CHAPTER ' + ROMAN[ch.n - 1], ch.finale ? 'THE FINALE' : ch.title);
  if (m === 'story' && !story.chapter && !story.pages.some(Boolean)) { hud.story('', FIRST_LINE[0], FIRST_LINE[1]); sound.say('first'); }
  if (game.chapter === 8) game.spellLit = true;   // the finale waits at the Vault
  hud.card('startCard', false); hud.card('overCard', false);
  document.getElementById('attract').classList.remove('on');
  hud.setScore(0); hud.setBall(1);
  tellApp({ type: 'new' });
  if (testReady) paintTest();
}
function attract() {
  mode = 'attract';
  table.setFlip('left', false); table.setFlip('right', false);
  bot = new Bot(table, Math.random, { miss: 0.08, gauntlet: 0.8 });
  game.start();
  hud.setBall(0);
  hud.setPages(story.pages, -1); world.pages = story.pages; world.pageCur = -1;
  showProgress();
  document.getElementById('attract').classList.add('on');
  if (testReady) paintTest();
}
attract();
hud.card('startCard', true);

// ------------------------------------------------------------------ events -> FX/audio
const FLIPX = Object.fromEntries([...table.main.flippers, ...table.deck.flippers].map((f) => [f.id, f.x]));
const BUMPI = { coil1: 0, coil2: 1, coil3: 2, crystalBumper: 3 };
let spinCool = 0, growlCool = 0;
table.on((e) => {
  world.onTable(e);
  const x = e.ball?.x ?? e.x ?? 244;
  switch (e.type) {
    case 'flip': audio.flip(FLIPX[e.id] ?? 244, e.up); break;
    case 'flipperHit': if (e.imp > 250) audio.flipperHit(FLIPX[e.id] ?? 244, e.imp); break;
    case 'wall': (e.name === 'outer' || e.name.startsWith('sling') ? audio.wood(x, e.imp) : audio.metal(x, e.imp)); break;
    case 'rubber': audio.rubber(x, e.imp); break;
    case 'reactorHit': audio.glass(x, e.imp); break;
    case 'bumper': audio.bumper(BUMPI[e.id] ?? 0, x); break;
    case 'sling': audio.sling(x); break;
    case 'standup': audio.crystal(x); break;
    case 'drop': audio.drop(x); break;
    case 'saucer':
      audio.saucer(x);
      if (e.id === 'lock' && e.ball) e.ball.enchantT = 5;
      break;
    case 'eject': audio.kick(x); break;
    case 'spinner': if (spinCool <= 0) { audio.spinner(x); spinCool = 0.25; } break;
    case 'sensor': if (e.id.startsWith('lane')) audio.lane(x); break;
    case 'drain': audio.drain(); world.twitch(); if (mode === 'play' && growlCool <= 0) { sound.sfx('growl', 0.7, 0.3); growlCool = 4; } break;
    case 'rampMade': audio.chime(); break;
    case 'liftStart': audio.lift(); break;
    case 'deckDrain': audio.pipe(); break;
    case 'kickback': audio.kickback(); break;
    case 'clack': audio.clack(); break;
    case 'launch': audio.launch(e.power); break;
  }
});

const tmpV = new THREE.Vector3();
function screenOf(at) {
  const h = at.world === 'deck' ? L.DECK_H : at.h ?? 0;
  world.toWorld(at.x, at.y, h + 30, tmpV).project(camera);
  return [(tmpV.x * 0.5 + 0.5) * window.innerWidth, (-tmpV.y * 0.5 + 0.5) * window.innerHeight];
}
// ------------------------------------------------------------------ the Midway Derby video mode
// Chapter 4: the Vault holds the ball, the title shows for a moment over the stilled table, the
// screen cuts to black and opens on Isadora's Midway Derby (src/derby). The pinball scene stands
// still meanwhile (no physics, no shadow or mirror redraw). The place decides the reward; then the
// screen cuts back and the Vault lets the ball go with a short ball save (rules.derbyResult).
const cut = document.createElement('div'); cut.id = 'd-cut';
cut.style.cssText = 'position:fixed;inset:0;z-index:31;background:#000;opacity:0;pointer-events:none;transition:opacity .35s';
document.body.append(cut);
let derbyT = -1, derbyOn = false, derby = null;
// The Derby (and the recorded sound) load after the table is up: on the site they are separate
// files, so the table opens sooner; in the single-file preview they are already inside.
let getDerby = null, derbyLoading = null, derbySilence = null;
const loadDerby = () => (derbyLoading ??= import('./derby/derby.js').then((m) => { getDerby = m.getDerby; derbySilence = m.silence; }, (e) => { derbyLoading = null; console.warn('derby', e); }));
let endT = 0;   // the ending scene (seconds left): the table stands still
// a chapter's introduction (banner + the camera's glance at its targets): every ball stops where
// it is and the chapter clock waits until the camera is back (Noam: the ball must wait for it)
const INTRO = 2.6; let introT = 0, cinderLine = -1;
// pages I, IV and VIII upgrade Cinder (eyes and breath, chest, wings): the camera turns to him while
// he roars and the table stands still, as for a chapter's introduction; the story card waits until the
// camera has turned back (Noam 2026-12-12)
const CINDER_PAGES = [0, 3, 7], CINDER_LOOK = 3.4;
function derbyCut(dt) {   // the moment between the Vault and the race
  derbyT -= dt;
  if (derbyT < 0.4) cut.style.opacity = '1';
  if (derbyT > 0) return;
  if (!getDerby) { derbyT = 0.05; loadDerby(); return; }   // still on its way: stay on black a moment longer
  derbyT = -1;
  releaseAll(); table.setFlip('left', false); table.setFlip('right', false);
  hud.clearCards();
  derby = getDerby(renderer);
  derbyOn = true; document.body.classList.add('derby');
  sound.setMusic(null, 'quiet');
  derby.open({ muted: audio.muted, onFinish: derbyDone, head: game.mission?.head ?? 0 });
  requestAnimationFrame(() => { cut.style.opacity = '0'; });
}
function derbyDone(place) {
  cut.style.transition = 'none'; cut.style.opacity = '1';
  derbyOn = false; document.body.classList.remove('derby');
  releaseAll(); last = performance.now();
  game.derbyResult(place);
  if (place === 1) world.later(0.6, () => world.fireworks());   // the race won: fireworks over the table
  requestAnimationFrame(() => requestAnimationFrame(() => { cut.style.transition = 'opacity .5s'; cut.style.opacity = '0'; }));
}
const derbyPress = (side) => { derby?.press(side); };

// ------------------------------------------------------------------ voices, effects and music (sound.js)
const CALLOUT = { 'SKILL SHOT': 'skill', JACKPOT: 'jackpot', 'ENCHANTMENT COMPLETE': 'enchant', HEART: 'ch9strike' };   // banners Cinder or the narrator call out
const PAGE_FX = { wind: 'windKey', fire: 'furnace', frost: 'ice', ink: 'quill', potion: 'potion', dark: 'lanterns', reactor: 'heartbeat' };   // the machine a won page wakes
// the world's own moments that make a sound: chapter I's lightning and Cinder's fire on each lane
world.onFx = (n, v) => {
  if (n === 'thunder' || n === 'thunderBig') audio.thunder(n === 'thunderBig');
  else if (n === 'fire') { audio.flame(); sound.sfx('growl', 0.6); }
  else if (n === 'whistle') { audio.whistle(); if (!sound.sfx('furnace', 0.8)) audio.flame(); }
  else if (n === 'shatter') { if (!sound.sfx('ice', 0.9)) audio.boom(); }
  else if (n === 'flare') audio.flame();
  else if (n === 'fireball') audio.flame();
  else if (n === 'whine') audio.whine(v);
  else if (audio[n]) audio[n]();   // hiss, boom, beam, rocket, pop
};
const ACT_FX = { fire: [null, 'furnace'], frost: [null, 'ice'], ink: [null, 'quill'], potion: [null, null, 'potion'], dark: [null, 'lanterns'] };   // a chapter's act begins (its index): the machine answers
let endMusicT = 0, snortT = 10, shooterT = 0;
// a chapter's count moved: a rune is written, and "one more!" when one shot is left to win
// ("now! strike the heart!" when the storm's heart needs one more strike)
function missionVoice(m) {
  if (m.need === 'rune') sound.sfx('quill', 0.8);
  const left = m.count - m.got;
  if (m.oneSaid || left !== 1 || m.count < 2) return;
  if (m.need === 'heart') { sound.say('strikeNow'); m.oneSaid = true; }
  else if (m.stepI === m.steps.length - 1) { sound.say('oneMore', 'call'); m.oneSaid = true; }
}
// each frame: the music's track and level, the urgent calls, the workshop clock and Cinder's snorts.
// quiet suspense: no chapter (or the chapter waits for the next ball); play: a chapter runs;
// urgent: its last 15 s, one shot left, or the storm's heart is open
function soundNow(dt) {
  growlCool -= dt;
  const m = game.mission;
  let track = sound.ctx && mode !== 'play' ? 'workshop' : null, level = 'quiet', short = false;
  if (endMusicT > 0) { endMusicT -= dt; track = 'ending'; level = 'play'; }
  else if (mode === 'play' && !m) { track = 'workshop'; if (game.ball > 1 && game.ball >= game.ballsTotal) level = 'play'; }   // (the last ball: a little more tension)
  else if (mode === 'play' && m.need !== 'derby') {
    const oneLeft = m.count - m.got === 1 && m.count > 1 && (m.need === 'heart' || m.stepI === m.steps.length - 1);
    const urgent = !m.paused && (m.left <= 15 || oneLeft || m.need === 'heart');
    short = !m.paused && m.left <= 10;
    track = m.finale ? 'storm' : m.dark ? 'lightsOut' : urgent ? 'hurry' : 'chapter';
    level = m.paused ? 'quiet' : urgent ? 'urgent' : 'play';
    if (!m.paused && !m.hurrySaid && m.left <= 15 && m.left > 11) m.hurrySaid = sound.say('hurry', 'call');
    if (!m.paused && !m.tenSaid && m.left <= 10 && m.left > 7) m.tenSaid = sound.say('tenSec', 'call');
  }
  audio.tickEvery = level === 'urgent' ? (short ? 0.25 : 0.5) : 1;
  audio.tickVol = level === 'urgent' ? 0.07 : level === 'quiet' ? 0.05 : 0.03;
  // Cinder snorts steam while the ball waits in the lane
  shooterT = mode === 'play' && table.balls.some((b) => b.mode === 'shooter') ? shooterT + dt : 0;
  if (shooterT > 4 && (snortT -= dt) <= 0) { sound.sfx('snort', 0.6); snortT = 12 + Math.random() * 8; }
  sound.setMusic(track, level);
  sound.update(dt);
}

game.onUi((u) => {
  if (mode === 'attract' && u.type === 'derbyStart') { setTimeout(() => game.derbyResult(1 + Math.floor(Math.random() * 4)), 0); return; }   // (the attract show skips the race)
  if (mode === 'attract' && u.type !== 'score') { if (u.type === 'over') game.start(); return; }
  switch (u.type) {
    case 'score':
      if (mode !== 'play') break;
      hud.setScore(u.total);
      if (u.at && (u.pts >= 1000 || u.why)) {
        const [sx, sy] = screenOf(u.at);
        hud.pop(u.why ? `${u.why} ${u.pts.toLocaleString('en-US')}` : u.pts.toLocaleString('en-US'), sx, sy, u.pts >= 25000, rig.mode === 'deck' && !u.why);
      }
      break;
    case 'banner': hud.banner(u.title, u.sub); if (CALLOUT[u.title]) sound.say(CALLOUT[u.title], 'call'); break;
    case 'sound': audio[u.name]?.(); break;
    case 'missionStart':
      world.missionStart(); world.roar(); if (!sound.sfx('chapterStart')) audio.roar();
      if (u.m.finale) sound.sfx('storm', 0.8, 1.2);
      if (u.m.dark) sound.say('ch7flame');   // (after the Still's line)
      hud.setPages(game.pages, game.chapter); rig.aimAt(world.targetPoints(game), INTRO); introT = INTRO; hud.holdStory(2.4);
      break;
    case 'mission': missionVoice(u.m); world.missionMoved(u.m); break;
    case 'wound': hud.banner('HEAD START ' + u.head, u.head >= 5 ? 'FULLY WOUND · SHOOT THE VAULT' : 'KEEP SPINNING'); sound.sfx('windKey', 0.5); world.wound(u.head); break;
    case 'shadow': world.shadowAt(u.at); break;
    case 'shadowHit': world.shadowHit(u.at); sound.sfx('lanterns', 0.7); break;
    case 'tourHit': world.tourHit(u); sound.sfx(u.id === 'fire' || u.id === 'dark' ? 'lanterns' : 'windKey', 0.55); break;   // (chapter I: thunder and fire come through world.onFx)
    case 'act': if (ACT_FX[u.m.id]?.[u.m.stepI]) sound.sfx(ACT_FX[u.m.id][u.m.stepI], 0.7); break;
    case 'derbyStart': derbyT = 1.6; break;
    case 'flame': audio.flame(); break;
    case 'wingSave': world.wingSave(u.side); audio.ballSaved(); break;   // (Cinder's "Got you!" comes with the story line)
    case 'heart': audio.heartbeat(); break;
    case 'heartHit': world.heartHit(); audio.flame(); break;
    case 'story': hud.story(u.head, u.who, u.text, u.long); if (LINE_OF[u.text]) sound.say(LINE_OF[u.text]); break;
    case 'page': {   // a page won: the chapter's machine wakes, Cinder roars, the page flies home; then his line and the diary
      world.pageFound(u.i); hud.setPages(game.pages, game.chapter);
      const fx = PAGE_FX[CHAPTERS[u.i]?.id];
      if (fx) sound.sfx(fx, 0.9);
      sound.sfx('roar', 0.6, 0.8); world.roar(0.8); sound.sfx('pageReturn', 0.9, 2.2);
      sound.say('ch' + (u.i + 1) + 'win');
      if (CINDER_PAGES.includes(u.i) && world.dragonMesh) { rig.aimAt(world.cinderFocus(), CINDER_LOOK, 0.08); introT = Math.max(introT, CINDER_LOOK); hud.holdStory(CINDER_LOOK + 0.3, true); }
      break;
    }
    case 'chapterWon':
      if (game.playMode === 'story') { story = { chapter: u.done ? 0 : Math.max(story.chapter, u.next), pages: u.pages, done: story.done || !!u.done }; saveStory(); }   // (a chapter played again never moves the checkpoint back)
      hud.setPages(game.pages, game.chapter);
      break;
    case 'storyDone':   // the ending: the table stands still while Isadora steps out of the grimoire
      hud.story('', DONE_LINE[0], DONE_LINE[1]); sound.say('done'); endMusicT = 34;
      hud.banner('A NEW CONJURER', 'ISADORA NAMES YOU THE CLOCKWORK CONJURER');
      endT = 11; world.onStrike = (n) => audio.bell(n === 12); world.ending(); if (!sound.sfx('stormBreak')) audio.stormBreak(); setTimeout(() => { if (!sound.sfx('roar')) audio.roar(); }, 3600);
      rig.aimAt([world.book.getWorldPosition(new THREE.Vector3()), world.toWorld(150, 760, 160)], 10.5);
      break;
    case 'overload': world.overload(); audio.overload(); sound.say('overload', 'call'); break;
    case 'tilt': hud.flashAlert('TILT', 'tilt', 3); audio.tilt(); sound.hush(); sound.say('tilt'); break;
    case 'danger': hud.flashAlert('DANGER', 'danger', 1.4); audio.danger(); sound.say('tiltWarn', 'call'); break;
    case 'extraBall': hud.setBall(game.ball, u.of); break;
    case 'ball': hud.setBall(u.n, u.of); if (u.n > 1) hud.banner('BALL ' + u.n, ''); if (u.n > 1 && u.n === u.of) sound.say('lastBall'); break;
    case 'bonus': hud.setScore(u.total); hud.banner('BONUS ' + u.pts.toLocaleString('en-US'), '× ' + u.x); break;
    case 'over':
      mode = 'over'; overT = 0; sound.say('gameOver');
      {
        const best = Number(store.get(HI_KEY)) || 0;
        if (u.score > best) store.set(HI_KEY, String(u.score));
        document.getElementById('final').textContent = 'FINAL SCORE ' + u.score.toLocaleString('en-US') + (u.score > best && best > 0 ? ' · NEW BEST' : best ? ' · BEST ' + best.toLocaleString('en-US') : '');
        tellApp({ type: 'over', score: u.score, mode: playMode, chapter: game.chapter });
      }
      showProgress();
      hud.card('overCard', true); paintTest();
      break;
  }
});

// ------------------------------------------------------------------ input
const held = { pull: false, pullT: 0 };
function nudge(kind) {
  if (mode !== 'play') return;
  game.nudge(kind);
  audio.nudge();
  rig.jolt(kind === 'left' ? 1 : kind === 'right' ? -1 : 0);
  world.tg.position.x = kind === 'left' ? 3 : kind === 'right' ? -3 : 0; world.tg.position.z = -3;
}
// Flipper state is derived from everything currently held (keys + touches), so a lost
// keyup / touchend can never leave a flipper latched: any later input event, a focus
// loss or a game start re-syncs it.
const keyHeld = { left: new Set(), right: new Set() };
function applyFlips() {
  if (mode !== 'play') return;
  for (const side of ['left', 'right']) {
    table.setFlip(side, keyHeld[side].size > 0 || [...touches.values()].some((o) => o.side === side));
  }
}
function releaseAll() { keyHeld.left.clear(); keyHeld.right.clear(); touches.clear(); applyFlips(); pullEnd(); }
// Windows drops the keyup of the first Shift (or Ctrl) released while both are held:
// once the modifier is no longer down at all, forget both sides of it.
function shiftCheck(e) {
  for (const s of Object.values(keyHeld)) {
    if (!e.shiftKey) { s.delete('ShiftLeft'); s.delete('ShiftRight'); }
    if (!e.ctrlKey) { s.delete('ControlLeft'); s.delete('ControlRight'); }
  }
}
function pullStart() { if (mode !== 'play') return; held.pull = true; held.pullT = 0; }
function pullEnd() { if (!held.pull) return; held.pull = false; table.release(); }

const KL = new Set(['ShiftLeft', 'KeyZ', 'ControlLeft']), KR = new Set(['ShiftRight', 'Slash', 'KeyM', 'ControlRight']);
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyB' && !e.repeat) askBench();   // speed test (start screen only)
  if (e.code === 'KeyI' && !e.repeat) fpsEl.style.display = fpsEl.style.display === 'none' ? 'block' : 'none';   // frame-rate readout
  // Flipper keys first and even when flagged as repeats: Windows reports the second Shift
  // (or Ctrl) of a pair as a repeat because the shared virtual key is already down, so
  // dropping repeats left the left flipper dead while the right one was held.
  shiftCheck(e);
  if (derbyOn) {   // the race is played as in the Derby app: ← → aim, ↑ ↓ power, Enter or Space rolls (or drag); a flipper leaves the result card
    if (derby?.key(e)) { e.preventDefault(); return; }
    if (KL.has(e.code) || KR.has(e.code)) { e.preventDefault(); if (!e.repeat) derbyPress(KL.has(e.code) ? 'left' : 'right'); }
    return;
  }
  if (derbyT > 0) { if (KL.has(e.code) || KR.has(e.code) || e.code === 'Space') e.preventDefault(); return; }
  if (KL.has(e.code)) { e.preventDefault(); if (!keyHeld.left.has(e.code)) { keyHeld.left.add(e.code); applyFlips(); } return; }
  if (KR.has(e.code)) { e.preventDefault(); if (!keyHeld.right.has(e.code)) { keyHeld.right.add(e.code); applyFlips(); } return; }
  if (e.repeat) { if (e.code === 'Space') e.preventDefault(); return; }
  if (mode !== 'play' && (e.code === 'Space' || e.code === 'Enter')) { e.preventDefault(); startGame(); return; }
  if (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowDown') { pullStart(); e.preventDefault(); }
  else if (e.code === 'KeyN' || e.code === 'ArrowUp') nudge('up');
  else if (e.code === 'KeyQ') nudge('left');
  else if (e.code === 'KeyP') nudge('right');
  else if (e.code === 'KeyF') toggleView();
});
window.addEventListener('keyup', (e) => {
  keyHeld.left.delete(e.code); keyHeld.right.delete(e.code); shiftCheck(e);
  if (KL.has(e.code) || KR.has(e.code) || e.key === 'Shift' || e.key === 'Control') applyFlips();
  else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowDown') pullEnd();
});

// touch: halves are flippers; a quick swipe nudges (up = bump, sideways = side shove)
const touches = new Map();
const cv = renderer.domElement;
cv.addEventListener('touchstart', (e) => {
  e.preventDefault();
  if (derbyOn) { for (const t of e.changedTouches) derbyPress(t.clientX < window.innerWidth / 2 ? 'left' : 'right'); return; }
  if (mode !== 'play') { startGame(); return; }
  // drop touches whose touchend never arrived
  const live = new Set([...e.touches].map((t) => t.identifier));
  for (const id of [...touches.keys()]) if (!live.has(id)) touches.delete(id);
  for (const t of e.changedTouches) {
    const side = t.clientX < window.innerWidth / 2 ? 'left' : 'right';
    touches.set(t.identifier, { side, x: t.clientX, y: t.clientY, t: performance.now(), done: false });
  }
  applyFlips();
}, { passive: false });
cv.addEventListener('touchmove', (e) => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    const s = touches.get(t.identifier); if (!s || s.done) continue;
    const dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (performance.now() - s.t < 300 && Math.hypot(dx, dy) > 50) {
      s.done = true;
      if (Math.abs(dx) > Math.abs(dy) * 1.2) nudge(dx > 0 ? 'left' : 'right');
      else if (dy < 0) nudge(s.x < window.innerWidth / 3 ? 'left' : s.x > (window.innerWidth * 2) / 3 ? 'right' : 'up');
    }
  }
}, { passive: false });
const touchEnd = (e) => {
  for (const t of e.changedTouches) {
    const s = touches.get(t.identifier); if (!s) continue;
    touches.delete(t.identifier);
  }
  const live = new Set([...e.touches].map((t) => t.identifier));
  for (const id of [...touches.keys()]) if (!live.has(id)) touches.delete(id);
  applyFlips();
};
cv.addEventListener('touchend', touchEnd); cv.addEventListener('touchcancel', touchEnd);
window.addEventListener('blur', releaseAll);
// Every sound stops when the player leaves for the app or the page is hidden (a frame that is
// taken away may keep its sound running on some phones), and comes back with the page.
function quiet(off) {
  if (off) { sound.hush(); audio.ctx?.suspend(); derbySilence?.(true); }
  else if (!document.hidden && !left) { audio.ctx?.resume(); derbySilence?.(audio.muted); }
}
let left = false;
document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); quiet(document.hidden); });
window.addEventListener('pagehide', () => { releaseAll(); quiet(true); });
window.addEventListener('pageshow', () => quiet(false));
cv.addEventListener('mousedown', (e) => { if (derbyOn) { derbyPress(e.clientX < window.innerWidth / 2 ? 'left' : 'right'); return; } if (mode !== 'play') startGame(); });
for (const id of ['startCard', 'overCard']) document.getElementById(id).addEventListener('click', () => startGame());
// The Android app (Capacitor): a standalone game, so the preview's test tools stay hidden there too
const NATIVE_APP = !!window.Capacitor?.isNativePlatform?.();
if (NATIVE_APP) for (const id of ['benchBtn', 'testBtn']) document.getElementById(id).style.display = 'none';
// In the app: Back to games on both cards and beside the switches, and the level on the start card
if (FRAMED) {
  for (const id of ['benchBtn', 'testBtn']) document.getElementById(id).style.display = 'none';   // tools stay on the preview
  for (const box of document.querySelectorAll('#startCard .box, #overCard .box')) {
    const b = document.createElement('button'); b.className = 'small back'; b.textContent = 'BACK TO GAMES';
    b.addEventListener('click', (e) => { e.stopPropagation(); left = true; quiet(true); tellApp({ type: 'exit' }); });
    box.append(b);
  }
  const g = document.createElement('button'); g.id = 'gamesBtn'; g.innerHTML = '◀<i> </i><b>GAMES</b>';
  g.addEventListener('click', (e) => { e.stopPropagation(); left = true; quiet(true); tellApp({ type: 'exit' }); });
  document.getElementById('btns').prepend(g);
}
{
  const n = document.createElement('p'); n.className = 'keys'; n.id = 'levelNote';
  n.textContent = { easy: 'Level: Easy · a flatter table, the ball rolls slower', normal: 'Level: Normal', hard: 'Level: Hard · a steeper table, the ball rolls faster' }[LEVEL];
  if (FRAMED || Q.has('level')) document.getElementById('storyProg').after(n);
}
document.getElementById('storyBtn').addEventListener('click', (e) => { e.stopPropagation(); startGame('story'); });
document.getElementById('arcadeBtn').addEventListener('click', (e) => { e.stopPropagation(); startGame('arcade'); });
// New story: a second tap erases the saved pages (so a stray tap cannot)
const newBtn = document.getElementById('newStory');
newBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (newBtn.dataset.sure) {
    story = { chapter: 0, pages: [], done: false }; saveStory(); delete newBtn.dataset.sure; newBtn.textContent = 'NEW STORY';
    hud.setPages(story.pages, -1); world.pages = story.pages; showProgress();
  } else { newBtn.dataset.sure = '1'; newBtn.textContent = 'TAP AGAIN TO ERASE THE SAVED STORY'; setTimeout(() => { delete newBtn.dataset.sure; newBtn.textContent = 'NEW STORY'; }, 4000); }
});
const pb = document.getElementById('plungerBtn');
pb.addEventListener('touchstart', (e) => { e.preventDefault(); pullStart(); }, { passive: false });
pb.addEventListener('touchend', (e) => { e.preventDefault(); pullEnd(); });
pb.addEventListener('mousedown', pullStart); pb.addEventListener('mouseup', pullEnd);
// a button's name and state: one line on wide screens, two (state below) on a phone
function label(el, name, state) { el.innerHTML = name + '<i>: </i><b>' + state + '</b>'; }
function toggleView() { rig.follow = !rig.follow; label(document.getElementById('viewBtn'), 'VIEW', rig.follow ? 'FOLLOW' : 'FIXED'); }
document.getElementById('benchBtn').addEventListener('click', (e) => { e.stopPropagation(); askBench(); });

// ------------------------------------------------------------------ test tools (Noam: a bypass to test the chapters)
// Switched on the start card (remembered on this device, or ?test). The start card then picks the
// story chapter to begin at (the pages before it count as found); during play START begins the
// current chapter at once (no Vault needed) and WIN wins it (the Derby: wins the race). Keys: J, K.
var testReady = true;   // (attract() runs before this point on load)
let testOn = Q.has('test') || store.get('cc-test') === '1';
const testBtn = document.getElementById('testBtn'), testPick = document.getElementById('testPick'), testBar = document.getElementById('testBar');
function paintTest() {
  testBtn.textContent = 'TEST TOOLS: ' + (testOn ? 'ON' : 'OFF');
  testPick.classList.toggle('on', testOn);
  testBar.classList.toggle('on', testOn && mode === 'play');
  testPick.querySelectorAll('button').forEach((b, i) => b.classList.toggle('cur', i === Math.min(8, story.chapter)));
}
[...ROMAN, 'F'].forEach((r, n) => {
  const b = document.createElement('button'); b.textContent = r; b.title = n < 8 ? CHAPTERS[n].title : 'THE STILLSTORM';
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    story = { chapter: n, pages: Array.from({ length: 8 }, (_, i) => i < n), done: story.done }; saveStory();
    hud.setPages(story.pages, -1); world.pages = story.pages; showProgress(); paintTest();
  });
  testPick.append(b);
});
testBtn.addEventListener('click', (e) => { e.stopPropagation(); testOn = !testOn; store.set('cc-test', testOn ? '1' : null); paintTest(); });
function testStart() {
  if (mode !== 'play' || game.mission || derbyOn || derbyT > 0) return;
  if (game.chapter === 8 && game.finaleTries >= 2) game.finaleTries = 1;
  game.spellLit = true; game.startChapter(null);
}
function testWin() {
  if (mode !== 'play') return;
  if (derbyOn) { derby.win(); return; }
  if (!game.mission) testStart();
  const m = game.mission; if (!m) return;
  if (m.need === 'derby') { derbyT = -1; cut.style.opacity = '0'; game.derbyResult(1); return; }
  game.chapterWon({ x: 244, y: 420 });
}
for (const [id, fn] of [['testStart', testStart], ['testWin', testWin]]) {
  const el = document.getElementById(id);
  el.addEventListener('click', (e) => { e.stopPropagation(); fn(); el.blur(); });
  el.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
}
window.addEventListener('keydown', (e) => {
  if (!testOn || e.repeat) return;
  if (e.code === 'KeyJ') testStart(); else if (e.code === 'KeyK') testWin();
});
paintTest();
document.getElementById('viewBtn').addEventListener('click', (e) => { e.stopPropagation(); toggleView(); });
document.getElementById('soundBtn').addEventListener('click', (e) => { e.stopPropagation(); audio.start(); sound.attach(); audio.muted = !audio.muted; if (audio.muted) sound.hush(); sound.snap(); derbySilence?.(audio.muted); label(document.getElementById('soundBtn'), 'SOUND', audio.muted ? 'OFF' : 'ON'); });
// Easier to read: bigger, high-contrast text and named shot markers (saved on this device)
const readBtn = document.getElementById('readBtn');
function setRead(on) {
  document.body.classList.toggle('read', on); world.easyRead = on; store.set('cc-read', on ? '1' : '0');
  readBtn.textContent = 'EASIER TO READ: ' + (on ? 'ON' : 'OFF'); readBtn.setAttribute('aria-pressed', String(on));
}
setRead(store.get('cc-read') === '1');
readBtn.addEventListener('click', (e) => { e.stopPropagation(); setRead(!document.body.classList.contains('read')); });
const musicBtn = document.getElementById('musicBtn');
label(musicBtn, 'MUSIC', sound.musicOn ? 'ON' : 'OFF');
musicBtn.addEventListener('click', (e) => { e.stopPropagation(); audio.start(); sound.attach(); sound.setMusicOn(!sound.musicOn); label(musicBtn, 'MUSIC', sound.musicOn ? 'ON' : 'OFF'); });

// ------------------------------------------------------------------ loop
let last = performance.now(), acc = 0, slow = 0, fast = 0, bloomOn = true, msAvg = 16, frameNo = 0, mirrorEvery = 2;
const fpsEl = document.createElement('div');
fpsEl.style.cssText = 'position:fixed;left:8px;top:8px;z-index:50;font:12px monospace;color:#fc6;background:#0009;padding:3px 6px;border-radius:4px;display:none;pointer-events:none;white-space:pre-line';
document.body.append(fpsEl);
let fpsN = 0, fpsT = 0, tier = 0, benchOn = false;
function askBench() { if (mode !== 'play' && !BENCH) { BENCH = true; hud.card('startCard', false); hud.card('overCard', false); } }
function startBench() {
  benchOn = true;
  const setRatio = (r) => { pixelRatio = r; renderer.setPixelRatio(r); resize(); };
  // one whole frame, as the loop draws it at full quality
  const renderFrame = () => {
    if (!world.benchNoMirror) world.updateReflection(renderer);
    renderer.shadowMap.needsUpdate = true;
    if (world.benchNoBloom) renderer.render(world.scene, camera); else composer.render();
  };
  // (a click on the results box closes it and returns to the start screen)
  runBench({ renderer, world, renderFrame, setRatio, maxRatio, gpu }).then((panel) => panel.addEventListener('click', () => {
    panel.remove(); benchOn = false; BENCH = false; hud.card('startCard', true);
  }));
}
const between = () => mode !== 'play' || !table.balls.some((b) => b.mode !== 'shooter' && b.mode !== 'gone');
// the progress line in the score panel: the chapter's count, or how close the Vault is to lighting
function progressNow() {
  if (mode !== 'play') return [''];
  const m = game.mission;
  if (m?.need === 'derby') return ['THE MIDWAY DERBY'];
  if (m?.derby) return [m.need === 'spin' ? `WIND ${m.got} / ${m.count} · HEAD START ${Math.floor((m.spins ?? 0) / HEAD_SPINS)}` : `HEAD START ${Math.floor((m.spins ?? 0) / HEAD_SPINS)} · TO THE VAULT`, isFinite(m.left) ? Math.ceil(Math.max(0, m.left)) : null];
  const miss = game.missingColours();   // the colours the vat can still take: "or" while it needs fewer than that
  if (miss.length) return ['NEEDS ' + miss.map((k) => POTION_COLOURS[k].name).join(m.count - m.got < miss.length ? ' OR ' : ' · '), isFinite(m.left) ? Math.ceil(Math.max(0, m.left)) : null];
  if (m?.need === 'tour' && m.order && m.each) return [`${SHOT_NAMES[m.shots[m.got]] ?? m.label} · ${m.got + 1} / ${m.count}`, isFinite(m.left) ? Math.ceil(Math.max(0, m.left)) : null];   // (the lane lit now)
  if (m) return [`${m.label} ${m.got} / ${m.count}`, isFinite(m.left) ? Math.ceil(Math.max(0, m.left)) : null];
  if (game.chapter === 8 && game.finaleTries >= 2) return [''];
  if (game.spellLit) return ['VAULT LIT · SHOOT IT', null, true];   // (story: the chapter still opens by itself after a few seconds, with no countdown shown)
  const c = game.crystals.filter(Boolean).length, d = table.main.drops.filter((x) => !x.up).length;
  return [c >= d ? `CRYSTALS ${c} / 3` : `GEARS ${d} / 3`];
}
function frame(now) {
  requestAnimationFrame(frame);
  if (benchOn) { last = now; return; }   // the speed test draws on its own
  // up to 66 ms per frame is simulated in full (real time down to 15 fps; slower than that, the game slows rather than jumps)
  const rawDt = Math.max(0, (now - last) / 1000), dt = Math.min(0.066, rawDt);
  last = now;
  if (derbyOn) {   // the table stands still: only the race moves and draws
    derby.frame(rawDt);
    audio.update(dt, { rollSpeed: 0, rampSpeed: 0, charge: game.charge });
    sound.update(dt);
    return;
  }
  if (endT > 0 && (endT -= dt) <= 0) game.ballSave = Math.max(game.ballSave, 6);
  if (introT > 0) introT -= dt;
  // Cinder speaks: the camera turns to him and every ball and the chapter clock wait until he is done
  // and the camera is back (Noam 2026-12-14); a line that starts during another camera shot is taken up
  // when that shot ends, for what is left of it
  if (mode === 'play' && sound.talker === 'Cinder' && sound.lineN !== cinderLine && introT <= 0 && derbyT <= 0 && endT <= 0 && world.dragonMesh && rig.mode === 'main') {
    cinderLine = sound.lineN;
    const left = sound.lineLeft();
    if (left > 0.6) { const d = left + 0.9; rig.aimAt(world.cinderFocus(), d, 0.08); introT = d; }
  }
  const still = derbyT > 0 || endT > 0 || introT > 0;
  if (derbyT > 0) derbyCut(dt);
  spinCool -= dt;

  // plunger pull
  if (held.pull) {
    const before = table.plunger;
    held.pullT += dt; table.pull(Math.min(1, held.pullT / 0.9));
    if (Math.floor(table.plunger * 10) !== Math.floor(before * 10)) audio.plungerTick();
  }
  // physics at 1200 Hz
  acc += still ? 0 : dt;
  let n = Math.min(130, Math.floor(acc / DT));
  acc -= n * DT; if (acc > DT * 4) acc = 0;
  while (n-- > 0) { if (bot) bot.tick(DT); table.step(); }
  table.events.length = 0;
  if (!still) game.update(dt);
  if (mode === 'attract' && bot && table.balls.some((b) => b.mode === 'shooter')) { /* bot plunges */ }
  if (mode === 'over') { overT += dt; if (overT > 8) { hud.card('overCard', false); attract(); } }

  // lighting states
  const mi = game.mission, relit = mi?.id === 'dark' ? (mi.stepI > 1 ? 3 : mi.need === 'tour' ? mi.done.length : 0) : 0;   // Lights Out: each lantern relit brings some light back
  world.dim = table.tilted ? 0.12 : mi?.dark ? 0.06 + 0.035 * relit : mi ? 0.16 : 1;   // chapters are dark scenes (Lights Out darker still): ball + flippers lit
  if (mode === 'play') { world.pages = game.pages; world.pageCur = game.chapter < 8 ? game.chapter : -1; }
  world.tg.position.multiplyScalar(Math.exp(-dt * 14));

  world.hear(sound.voiceLevel(), sound.talker); world.update(dt, game);
  rig.update(dt, table.balls);
  hud.setTilt(game.tiltMeter);
  hud.setProgress(...progressNow());
  hud.setMission(table.deckTime > 0 ? `ANNEX ${Math.ceil(table.deckTime)}s` : '');
  hud.update(dt);
  pb.classList.toggle('on', mode === 'play' && table.balls.some((b) => b.mode === 'shooter') && matchMedia('(pointer: coarse)').matches);

  // audio loops
  let roll = 0, rampSp = 0;
  if (!still) for (const b of table.balls) { if (b.mode === 'play' || b.mode === 'deck') roll = Math.max(roll, Math.hypot(b.vx, b.vy)); if (b.mode === 'rail') rampSp = Math.max(rampSp, Math.abs(b.u)); }
  audio.update(dt, { rollSpeed: roll, rampSpeed: rampSp, charge: game.charge });
  soundNow(dt);

  // render: one cube face for the ball reflection, shadows once, then the composer
  // (the mirror refreshes a face every other frame: a whole turn in 12 frames)
  // the lite switch rebuilds the shaders (a short pause): only while no ball is moving
  if (wantLite && !world.lite && between()) { world.setLite(); bloomOn = false; store.set('cc-lite', gpu); }
  if (HQ || (frameNo++ % mirrorEvery) === 0) world.updateReflection(renderer);
  renderer.shadowMap.needsUpdate = true;
  if (bloomOn) composer.render(); else renderer.render(world.scene, camera);
  if (BENCH && !benchOn && now > 6000 && world.modelTally.ok + world.modelTally.bad >= 6) startBench();

  // adaptive quality
  msAvg = msAvg * 0.95 + Math.min(0.2, rawDt) * 1000 * 0.05;
  fpsN++; fpsT += rawDt;
  if (fpsT > 0.5) { fpsEl.textContent = `${Math.round(fpsN / fpsT)} fps · quality ${pixelRatio.toFixed(2)}x${bloomOn ? '' : ' · no bloom'}${world.lite ? ' · lite' : ''}${tier > 2 ? ' · lean' : ''}\n${gpu.slice(0, 70)}${softwareGL ? '\nSOFTWARE DRAWING: turn on graphics acceleration in the browser settings' : ''}`; fpsN = 0; fpsT = 0; }
  if (!HQ && !BENCH && now > 5000) {   // (not while the page is still loading and building shaders)
    // (a 60 Hz screen holds a fast machine at ~16.7 ms: that counts as having time to spare)
    if (msAvg > 19) { slow += dt; fast = 0; } else if (msAvg < 17.5) { fast += dt; slow = 0; } else { slow = fast = 0; }
    const setRatio = (r) => { pixelRatio = r; renderer.setPixelRatio(r); resize(); };
    // a slow machine steps down: resolution to 1x, bloom off, the lite scene, then lower resolution and a slower mirror
    if (slow > 1.5) {
      slow = 0;
      if (pixelRatio > 1) { ratioCap = pixelRatio - 0.25; setRatio(Math.max(1, ratioCap)); }
      else if (bloomOn) bloomOn = false;
      else if (!wantLite) wantLite = true;
      else if (pixelRatio > 0.75 && world.lite) { ratioCap = Math.max(0.75, pixelRatio - 0.125); setRatio(ratioCap); }
      else if (world.lite && tier < 3) { tier = 3; mirrorEvery = 4; }
    } else if (fast > 8 && pixelRatio < ratioCap) {
      fast = 0; setRatio(Math.min(ratioCap, pixelRatio + 0.25));
    }
  }
}
requestAnimationFrame(frame);

// debug handle
sound.preload().then(() => loadDerby());   // after the table: the sound pack, then the Derby
window.__pin = { derby: () => derby, derbyOn: () => derbyOn, G: game, T: table, W: world, rig, camera, renderer, balls: table.balls, flippers: table.main.flippers, startGame, sound, demo: () => { bot = new Bot(table, Math.random, { miss: 0.04, gauntlet: 0.9 }); }, startPull: pullStart, release: pullEnd, nudge, audio, setMode: (m) => (mode = m) };
