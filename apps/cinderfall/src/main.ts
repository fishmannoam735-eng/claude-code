import * as THREE from 'three';
import { guessTier, isAutoQuality, isTouchDevice, settingsFor, type Tier } from './quality';
import { prefetch, watch } from './net';
import { loadPhotos } from './photos';
import { loadScans } from './scans';
import { Eye, FootShadows, groundMist, rimLight } from './light';
import { makeSky, makeEnvironment, SUN_DIR, FOG_COLOR } from './sky';
import { buildTerrain, heightAt } from './terrain';
import { buildProps } from './props';
import { mergeStatic, chunkInstances, leaveOutSpecks, castNear, castsInto } from './merge';
import { buildEffects } from './effects';
import { Hero, placeholderHero } from './hero';
import { Input } from './input';
import { Player, VIEW, type View } from './player';
import { buildPost, type Post } from './post';
import { Dummy, segSegDist } from './arena';
import { Fx, Streaks, STREAKS } from './fx';
import { EnemyModel, type Enemy } from './enemy';
import { Level } from './level';
import { buildSite, type Site } from './site';
import { START } from './terrain';
import { fetchSounds, Sound, type Struck, type Voice } from './sound';
import { BITE, ATTACKS } from './combat';
import { Menu } from './menu';
import { levelOf } from './growth';
import { dropSave, readSave, writeSave, type Save } from './save';
import { keptView, lookSpeed, loudness, readOptions, store, writeOptions, type Options } from './store';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
// (Opened from a Home Screen, the window may not be drawing yet: then it goes on without waiting for that.)
const nextFrame = () =>
  new Promise<void>((r) => {
    requestAnimationFrame(() => setTimeout(r, 0));
    setTimeout(r, 250);
  });
/** What index.html does when the game cannot start, and the end of that once it has. */
const page = window as unknown as { cinderfallStuck?: (why: string) => void; cinderfallReady?: () => void };

const tier: Tier = guessTier();
const auto = isAutoQuality();
const touch = isTouchDevice();
const q = settingsFor(tier, touch);

// ---------------------------------------------------------------- renderer

const canvas = $<HTMLCanvasElement>('game');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: q.antialias,
  powerPreference: 'high-performance',
  stencil: false,
});
let pixelRatio = Math.min(devicePixelRatio, q.pixelRatio);
renderer.setPixelRatio(pixelRatio);
/**
 * The size the picture is drawn at, in page pixels: the canvas's own size on
 * the page, which the style sheet keeps at the whole screen. (Not the
 * window's innerWidth: when an iPhone is turned, 'resize' can come while that
 * still holds the old size, and the game stayed as narrow as the upright
 * phone.)
 */
const view = { w: 0, h: 0 };
function measureView() {
  const w = canvas.clientWidth || innerWidth;
  const h = canvas.clientHeight || innerHeight;
  if (w === view.w && h === view.h) return false;
  view.w = w;
  view.h = h;
  renderer.setSize(w, h, false);
  return true;
}
measureView();
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.2;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = q.shadows;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.info.autoReset = false;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(FOG_COLOR, q.fogDensity);
const camera = new THREE.PerspectiveCamera(touch ? 62 : 55, view.w / view.h, 0.1, 1400);

// ---------------------------------------------------------------- loading

const bar = $('progress-bar');
const startBtn = $<HTMLButtonElement>('start');
const setProgress = (f: number) => (bar.style.width = `${Math.round(f * 100)}%`);

const headphones = touch ? 'Best with headphones, phone held sideways' : 'Best with headphones';
$('controls-hint').textContent = headphones;
$('controls').append(
  ...(touch
    ? [
        ['Left thumb', 'Move; push to the edge to run'],
        ['Right thumb', 'Look around'],
        ['Light', 'Quick attack; press again for a combo'],
        ['Heavy', 'Slow, strong attack'],
        ['Roll', 'Dodge; nothing can hit you mid-roll'],
        ['Jump', 'Over low blows; Light or Heavy in the air strikes from above'],
        ['Parry', 'Knock a blow aside, just as it lands'],
        ['Kick', 'Break a raised shield'],
        ['Flask', 'Drink to heal'],
        ['Lock', 'Keep facing the nearest enemy'],
        ['Sword', 'Draw or sheathe; without it you use your fists'],
      ]
    : [
        ['W A S D', 'Move'],
        ['Shift', 'Run'],
        ['Mouse', 'Look around'],
        ['Left click / J', 'Quick attack; again for a combo'],
        ['Right click / K', 'Slow, strong attack'],
        ['Space', 'Roll; nothing can hit you mid-roll'],
        ['X', 'Jump; attack in the air to strike from above'],
        ['F', 'Parry, just as the blow lands'],
        ['C', 'Kick, to break a raised shield'],
        ['E', 'Drink from the flask to heal'],
        ['Q / middle click', 'Lock on to an enemy'],
        ['G', 'Light or rest at a bonfire, walk through fog'],
        ['R', 'Draw or sheathe the sword'],
        ['V / wheel', 'Camera sliders / camera distance'],
        ['M', 'Sound on or off'],
        ['Esc / P', 'Menu'],
      ]
  ).flatMap(([k, what]) => {
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = k;
    dd.textContent = what;
    return [dt, dd];
  }),
);

let player: Player;
let effects: ReturnType<typeof buildEffects>;
let sky: ReturnType<typeof makeSky>;
let post: Post | null = null;
let sun: THREE.DirectionalLight;
let fill: THREE.DirectionalLight;
let grassMat: THREE.MeshStandardMaterial | null = null;
/** Why the knight model failed to load, shown in the game until it loads. */
let heroError = '';
let dummy: Dummy;
let site: Site;
let mist: ReturnType<typeof groundMist>;
let feet: FootShadows;
const eye = new Eye();
const sunAt = new THREE.Vector3();
let level: Level;
let fx: Fx;

/** Lock-on marker: a small glowing ring on the target's chest, drawn over everything. */
const lockMark = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,240,225,1)');
  grad.addColorStop(0.35, 'rgba(255,170,140,0.9)');
  grad.addColorStop(0.6, 'rgba(220,70,50,0.35)');
  grad.addColorStop(1, 'rgba(220,70,50,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
  s.scale.setScalar(0.16);
  s.renderOrder = 10;
  s.visible = false;
  return s;
})();
const lockBtn = document.getElementById('atk-lock');
const streaks = new Streaks();

/** Light on the edges of a figure's every part. */
function edges(o: THREE.Object3D, strength: number) {
  const done = new Set<THREE.Material>();
  o.traverse((m) => {
    const mat = (m as THREE.Mesh).material;
    if (!mat) return;
    for (const x of Array.isArray(mat) ? mat : [mat])
      if ((x as THREE.MeshStandardMaterial).isMeshStandardMaterial && !done.has(x)) {
        done.add(x);
        rimLight(x, strength);
      }
  });
}

const file = (path: string) => new URL(path, location.href).href;
const HERO = file('models/hero.gltf.json');
const MOCAP = file('anim/mixamo.json');
const BODIES = ['enemy', 'soldier', 'guard', 'boss'].map((n) => file(`models/${n}.gltf.json`));

/**
 * Shaders are made for what they draw into: made for the screen, they would
 * all have to be made again on the first frame of play, which froze a phone
 * for a moment just as the game began.
 */
async function readyShaders(what: THREE.Object3D) {
  renderer.setRenderTarget(post?.target ?? null);
  const made = renderer.compileAsync(what, camera, scene);
  renderer.setRenderTarget(null);
  // (Never waited for longer than it would take to do without.)
  await Promise.race([made, new Promise((r) => setTimeout(r, 6000))]);
}

async function load() {
  // Everything needed to begin is asked for at once, and what can wait only
  // after it: a phone's line is the slowest part of starting.
  const part = { photos: 0, hero: 0, built: 0 };
  const show = () => setProgress(part.photos * 0.35 + part.hero * 0.35 + part.built * 0.3);
  watch(HERO, (f) => ((part.hero = f), show()));
  const sharp = Math.min(q.anisotropy, renderer.capabilities.getMaxAnisotropy());
  const pictures = Promise.all([loadPhotos(q.smallPhotos, tier === 'low', sharp, (f) => ((part.photos = f), show())), loadScans(q.smallPhotos, tier === 'low', sharp)]);
  const needed = [pictures, prefetch(HERO), prefetch(MOCAP)];
  void Promise.allSettled(needed).then(() => {
    for (const u of BODIES) prefetch(u).catch(() => {});
    void fetchSounds(file('.')).catch(() => {});
  });
  const built = async (f: number) => {
    part.built = f;
    show();
    // Yield, so the progress bar can paint.
    await nextFrame();
  };
  await pictures;
  sky = makeSky();
  scene.add(sky.mesh);
  scene.environment = makeEnvironment(renderer);
  scene.environmentIntensity = 0.9;
  await built(0.1);

  // Light: a low warm sun behind the haze, and a cold fill from the clouds.
  sun = new THREE.DirectionalLight(0xffb884, 3.0);
  sun.castShadow = q.shadows;
  sun.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
  const sd = q.shadowDistance / 2;
  Object.assign(sun.shadow.camera, { left: -sd, right: sd, top: sd, bottom: -sd, near: 1, far: 260 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(0x8090a8, 0x5a5148, 1.9));
  // A soft fill from the camera's side so the hero reads against the bright
  // horizon instead of becoming a black cut-out. Casts no shadow.
  fill = new THREE.DirectionalLight(0xb4c0d4, 1.1);
  scene.add(fill, fill.target);

  scene.add(buildTerrain(q));
  await built(0.3);

  const props = buildProps(q);
  mergeStatic(props.root);
  chunkInstances(props.root);
  props.root.traverse((o) => {
    if (o.name === 'grass' && (o as THREE.InstancedMesh).isInstancedMesh) grassPatches.push(o as THREE.InstancedMesh);
  });
  scene.add(props.root);
  site = buildSite(q, props.mats);
  chunkInstances(site.root);
  scene.add(site.root);
  scene.add(lockMark);
  grassMat = props.grassMaterial;
  await built(0.5);

  mist = groundMist(q.mist);
  feet = new FootShadows(20, q.shadows ? 0.45 : 0.72);
  scene.add(mist.root, feet.mesh);
  effects = buildEffects(q);
  scene.add(effects.group);
  await built(0.6);

  // The hero.
  let hero = new Hero(q.textureSize);
  let heroObj: THREE.Object3D = hero.root;
  try {
    await hero.load(HERO, MOCAP);
  } catch (e) {
    console.warn('Hero model failed to load; using a stand-in.', e);
    heroObj = placeholderHero();
    heroError = e instanceof Error ? e.message : String(e);
    // Say so on screen, so a stand-in is never mistaken for the real hero.
    $('controls-hint').textContent = `Knight model did not load (${heroError}); showing a stand-in and trying again.`;
    // Keep trying in the background; swap the knight in when he arrives.
    const retry = async (n: number) => {
      const h = new Hero(q.textureSize);
      try {
        await h.load(HERO, MOCAP);
        hero = h;
        heroError = '';
        edges(h.root, 1);
        await readyShaders(h.root);
        player.swapHero(h.root, h);
        hintEl.textContent = 'Knight model loaded.';
        hintEl.classList.remove('gone');
        setTimeout(() => hintEl.classList.add('gone'), 3000);
      } catch (e2) {
        heroError = e2 instanceof Error ? e2.message : String(e2);
        if (n < 6) setTimeout(() => retry(n + 1), 4000);
      }
    };
    setTimeout(() => retry(1), 3000);
  }
  scene.add(heroObj);
  edges(heroObj, 1);
  // A training dummy a few steps ahead of where you start.
  dummy = new Dummy(START.x + 0.4, START.z - 3.4);
  fx = new Fx(q.tier === 'low' ? 0.5 : q.tier === 'medium' ? 0.8 : 1);
  scene.add(dummy.group, fx.group, streaks.mesh, ring);
  player = new Player(camera, heroObj, hero.ready ? hero : null);
  level = new Level(player, site);
  post = buildPost(renderer, scene, camera, q.bloom, q.rays, touch ? 3 : 2);
  // The enemies load in the background: the game starts without waiting.
  const enemies = async (n: number): Promise<void> => {
    try {
      level.populate(await EnemyModel.all((n) => file(`models/${n}.gltf.json`)));
      const all = new THREE.Group();
      for (const e of level.enemies) {
        edges(e.root, 1.15);
        all.add(e.root);
        if (e.cape) all.add(e.cape.mesh);
      }
      await readyShaders(all);
      // One body a frame: each has pictures to send to the graphics chip.
      for (const o of [...all.children]) {
        o.traverse((m) => {
          const map = (m as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          for (const t of [map?.map, map?.normalMap, map?.roughnessMap]) if (t) renderer.initTexture(t);
        });
        scene.add(o);
        await nextFrame();
      }
    } catch (e) {
      console.warn('Enemies failed to load.', e);
      if (n < 6) setTimeout(() => void enemies(n + 1), 4000);
    }
  };
  await built(0.8);

  // Make the shaders and draw once, behind the title, rather than on the first frames of play.
  player.update(0.016, new Input(document.createElement('canvas')));
  await readyShaders(scene);
  await built(0.95);
  aim();
  post.render(0);
  await built(1);
  void enemies(1).finally(() => setTimeout(() => (settled = true), 3000));

  page.cinderfallReady?.();
  if (!heroError) $('controls-hint').textContent = headphones;
  startBtn.disabled = false;
  startBtn.textContent = saved ? 'Continue' : 'New game';
  $('title').classList.add('ready');
  if (!menu.open && (document.activeElement === document.body || !document.activeElement)) startBtn.focus({ preventScroll: true });
  if (saved) {
    const n = saved.embers;
    saveLine.textContent = `Level ${levelOf(saved.growth)} · ${n} ember${n === 1 ? '' : 's'}${saved.won ? ' · Nightshade has fallen' : ''}`;
    saveLine.hidden = newBtn.hidden = false;
  } else $('no-save').hidden = false;
}

// ---------------------------------------------------------------- HUD

const fpsEl = $('fps');
const detailEl = $('perf-detail');
const hintEl = $('hint');

function markQuality() {
  const current = auto ? 'auto' : tier;
  document.querySelectorAll<HTMLButtonElement>('#quality button[data-q]').forEach((b) => {
    b.classList.toggle('on', b.dataset.q === current);
    b.onclick = () => {
      store.set('hr.quality', b.dataset.q!);
      keep();
      const url = new URL(location.href);
      url.searchParams.delete('q');
      location.replace(url.href);
    };
  });
}

// ---------------------------------------------------------------- loop

let input: Input;
const grassPatches: THREE.InstancedMesh[] = [];
let last = performance.now();
let frames = 0;
let acc = 0;
let lowFor = 0;
let highFor = 0;
let cooldown = 4;
let shadowsOn = q.shadows;
let bloomOn = q.bloom;
const maxRatio = Math.min(devicePixelRatio, q.pixelRatio);
/** Auto stays at least this sharp; and at least the second even when the game would otherwise crawl. */
const minRatio = Math.min(1, maxRatio);
const lastRatio = Math.min(0.85, maxRatio);
/** One step down that can hardly be seen, taken sooner. */
const softRatio = Math.max(minRatio, maxRatio * 0.88);
let ceiling = maxRatio;
/** Auto only judges once everything has arrived: until then the odd stutter is the loading. */
let settled = false;
const tierName: Record<Tier, string> = { low: 'Low', medium: 'Medium', high: 'High' };

/** The picture before it was made coarser, and how fast that was; to tell whether it helped. */
let before: { ratio: number; fps: number } | null = null;
/** Coarser did not make it quicker: something else holds it back, such as a phone saving power at 30 a second. */
let useless = false;

function adapt(fps: number) {
  // Only in Auto. Called twice a second. A sharp picture at 45 a second is
  // better to play than a blurred one at 60, so it only gives something up
  // when the game is truly slow, and what is seen least goes first.
  if (!auto || !settled || document.hidden) return;
  if (cooldown > 0) {
    cooldown--;
    return;
  }
  highFor = fps > 55 ? highFor + 1 : 0;
  // (Held at 30 by the phone itself: nothing to gain by giving up more.)
  const slow = !useless && pixelRatio > softRatio + 0.01 ? 50 : 40;
  lowFor = fps < slow && !(useless && fps > 27) ? lowFor + 1 : 0;
  if (lowFor >= 4) {
    lowFor = 0;
    cooldown = 3;
    if (before && !useless && pixelRatio <= before.ratio * 0.85 && fps < before.fps * 1.08) {
      useless = true;
      ceiling = before.ratio;
      setRatio(before.ratio);
    } else if (!useless && pixelRatio > minRatio + 0.01) {
      before ??= { ratio: pixelRatio, fps };
      ceiling = pixelRatio - 0.05;
      setRatio(pixelRatio > softRatio + 0.01 ? softRatio : Math.max(minRatio, pixelRatio - 0.15));
    } else if (shadowsOn && fps < 33) {
      // Only the figures cast one. (Not none at all: every shader would have to be made anew.)
      shadowsOn = false;
      scene.traverse((o) => {
        if (!(o as THREE.SkinnedMesh).isSkinnedMesh) o.castShadow = false;
      });
    } else if (bloomOn && fps < 28) {
      bloomOn = false;
      post?.setBloom(false);
    } else if (!useless && fps < 25 && pixelRatio > lastRatio + 0.01) {
      ceiling = minRatio;
      setRatio(lastRatio);
    }
  } else if (highFor >= 24) {
    // Room to spare for a while: a little sharper, and in time as sharp as at the start.
    highFor = 0;
    if (pixelRatio + 0.09 <= ceiling) setRatio(Math.min(ceiling, pixelRatio + 0.1));
    else ceiling = Math.min(maxRatio, ceiling + 0.05);
  }
}

function setRatio(r: number) {
  pixelRatio = r;
  renderer.setPixelRatio(r);
  post?.setSize(view.w, view.h);
}

// Combat feedback.
let hitStop = 0;
const bladeA = new THREE.Vector3();
const bladeB = new THREE.Vector3();
/** Points along the blade, hilt to tip, and where they were last frame. */
const SWEEP_K = [0, 0.25, 0.5, 0.75, 1];
/**
 * Pressed up close the arm is already past the other body when the blade
 * comes round, so the blade alone would miss: while a cut is live, anyone
 * standing within arm's reach in front of the one cutting is struck.
 */
const CLOSE = 1.35;
function closeIn(from: THREE.Vector3, facing: number, to: THREE.Vector3, reach = CLOSE) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const d = Math.hypot(dx, dz);
  if (d > reach) return false;
  if (d < 1e-4) return true;
  // Within 60 degrees either side of where he faces.
  return (dx * Math.sin(facing) + dz * Math.cos(facing)) / d > 0.5;
}
const sweepNow = SWEEP_K.map(() => new THREE.Vector3());
const sweepPrev = SWEEP_K.map(() => new THREE.Vector3());
const axA = new THREE.Vector3();
const axB = new THREE.Vector3();
const hitAt = new THREE.Vector3();
let hadBlade = false;
const staminaEl = $('stamina-fill');
const staminaBar = $('stamina');
let wasWinded = false;

// Sound. Browsers allow it only once the player has pressed something, so it
// starts with the game.
let sound: Sound | null = null;
let muted = store.get('hr.muted') === '1';
const muteBtn = $('mute');
function showMute() {
  muteBtn.textContent = muted ? 'Sound off' : 'Sound on';
  muteBtn.classList.toggle('on', !muted);
}
function toggleMute() {
  muted = !muted;
  store.set('hr.muted', muted ? '1' : '0');
  sound?.setMuted(muted);
  showMute();
}
muteBtn.addEventListener('click', toggleMute);
addEventListener('keydown', (e) => {
  if (e.code === 'KeyM' && !e.repeat) toggleMute();
});
showMute();

// The camera: how far, how high and to which side, as the player likes it.
const camEl = $('cam');
let framing = false;
const DEG = 180 / Math.PI;
const CAM_BARS = [
  { key: 'dist', el: $<HTMLInputElement>('cam-dist'), out: $('cam-dist-out'), unit: 1, text: (v: number) => `${v.toFixed(1)} m` },
  { key: 'angle', el: $<HTMLInputElement>('cam-angle'), out: $('cam-angle-out'), unit: DEG, text: (v: number) => `${Math.round(v)}°` },
  { key: 'side', el: $<HTMLInputElement>('cam-side'), out: $('cam-side-out'), unit: 1, text: (v: number) => (Math.abs(v) < 0.03 ? 'middle' : `${Math.abs(v).toFixed(2)} m ${v < 0 ? 'left' : 'right'}`) },
] as const;
function setView(v: Partial<View>, save = true) {
  for (const b of CAM_BARS) {
    const want = v[b.key];
    if (want !== undefined && Number.isFinite(want)) player.view[b.key] = THREE.MathUtils.clamp(want, +b.el.min / b.unit, +b.el.max / b.unit);
    const shown = player.view[b.key] * b.unit;
    b.el.value = String(shown);
    b.out.textContent = b.text(shown);
  }
  if (v.angle !== undefined) player.pitch = player.view.angle;
  if (save) store.set('hr.view3', JSON.stringify(player.view));
}
function setFraming(on: boolean) {
  framing = on;
  camEl.hidden = !on;
  document.body.classList.toggle('framing', on);
  if (on) {
    document.exitPointerLock?.();
    setView({ angle: player.view.angle }, false);
    input.sleep(true);
  } else {
    (document.activeElement as HTMLElement | null)?.blur();
    // (What was pressed meanwhile is not for the fight.)
    input.sleep(false);
  }
}
function startCamera() {
  setView({ ...VIEW, ...keptView() }, false);
  for (const b of CAM_BARS) b.el.addEventListener('input', () => setView({ [b.key]: +b.el.value / b.unit }));
  $('cam-reset').addEventListener('click', () => setView(VIEW));
  $('cam-done').addEventListener('click', () => setFraming(false));
  canvas.addEventListener('pointerdown', () => framing && setFraming(false));
  canvas.addEventListener('wheel', (e) => setView({ dist: player.view.dist * Math.exp(Math.sign(e.deltaY) * 0.07) }), { passive: true });
}

// The menu, and keeping the game.
const options = readOptions();
let kept = true;
function keep() {
  if (input) kept = writeSave(level.toSave());
}
function useOptions() {
  const o = options;
  document.body.classList.toggle('fps', o.fps);
  if (!player) return;
  sound?.setLevels(loudness(o.effects), loudness(o.air), loudness(o.music));
  Object.assign(player.likes, { look: lookSpeed(o.look), flip: o.flip, shake: o.shake });
}
function openMenu(at: 'pause' | 'fire') {
  if (menu.open || framing) return;
  keep();
  input.sleep(true);
  menu.enter(at);
  document.exitPointerLock?.();
}
const menu = new Menu({
  options,
  knight: () => ({ embers: level.embers, growth: player.growth, place: level.place, lost: level.lost?.count ?? 0 }),
  grow(gift, by, price) {
    level.embers -= price;
    player.grow({ ...player.growth, [gift]: player.growth[gift] + by });
    player.restore();
    if (by > 0) sound?.gather();
    else sound?.lock(false);
    bars();
    keep();
  },
  changed(key: keyof Options, sample) {
    useOptions();
    writeOptions(options);
    if (sample && key === 'effects') sound?.swing(true, 1);
  },
  closed() {
    // Back on the first screen.
    if (!input) return cameFrom?.focus({ preventScroll: true });
    input.sleep(false);
    keep();
    // Back to looking with the mouse. (A browser may want a click first.)
    if (!touch) void canvas.requestPointerLock?.()?.catch?.(() => {});
  },
  quit() {
    keep();
    location.reload();
  },
  kept: () => kept,
});
function startMenu() {
  $('menu-open').addEventListener('click', () => openMenu('pause'));
  $('cam-open').addEventListener('click', () => {
    menu.close(true);
    setFraming(true);
  });
  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'KeyV' && !menu.open) setFraming(!framing);
    else if (e.code === 'Escape' || e.code === 'KeyP') {
      if (framing) setFraming(false);
      else if (menu.open) menu.escape();
      else openMenu('pause');
    }
  });
  // Escape takes the mouse back before the page hears of it: that is a pause, too.
  let held = false;
  document.addEventListener('pointerlockchange', () => {
    const now = document.pointerLockElement === canvas;
    if (held && !now) openMenu('pause');
    held = now;
  });
  // Gone to another page or app, or a call comes in.
  document.addEventListener('visibilitychange', () => document.hidden && openMenu('pause'));
  addEventListener('pagehide', keep);
}
function startSound() {
  try {
    const ctx = new AudioContext();
    sound = new Sound(ctx, new URL('.', location.href).href);
    sound.setMuted(muted);
    // A phone stops the sound when the game goes to the background (or a
    // call comes in): silent while away, back on return or the next touch.
    document.addEventListener('visibilitychange', () => void (document.hidden ? ctx.suspend() : ctx.resume()));
    addEventListener('pointerdown', () => ctx.state !== 'running' && !document.hidden && void ctx.resume());
  } catch (e) {
    console.warn('No sound.', e);
  }
}

/** What each thing was doing last frame, to tell when a sound is due. */
const heard = { serial: 0, cut: false, steps: 0, draw: true, alive: true };
const heardOf = new Map<Enemy, { steps: number; cuts: number; swings: number; alive: boolean; engaged: boolean; idle: number }>();
const voiceOf = (e: Enemy): Voice => (e.kind.boss ? 'queen' : e.type === 'soldier' ? 'dead' : 'man');
/** What a blade finds in him. */
const struckOf = (e?: Enemy): Struck => (!e ? 'wood' : e.kind.boss ? 'cinder' : e.type === 'soldier' ? 'bone' : e.type === 'guard' ? 'flesh' : 'armour');
const healedEl = $('healed');
const flaskEl = $('flask');
const flaskCount = $('flask-count');
let healGlow = 0;

/** How loud something at `p` is, and to which side. */
function placed(p: THREE.Vector3) {
  const dx = p.x - camera.position.x;
  const dz = p.z - camera.position.z;
  const d = Math.hypot(dx, dz) || 1;
  const right = (dx * Math.cos(player.yaw) - dz * Math.sin(player.yaw)) / d;
  return { gain: Math.min(1, 5 / d) ** 1.4, pan: right * 0.7 };
}

function soundStep(dt: number) {
  const s = sound;
  const h = heard;
  const c = player.combat;
  const hero = player.heroAnimation;
  for (const e of player.events) {
    if (e === 'heal') healGlow = 1;
    if (e === 'gulp') s?.gulp();
    else if (e === 'heal') s?.heal();
    else if (e === 'no') s?.no();
    else s?.lock(e === 'lock');
  }
  player.events.length = 0;
  healGlow = Math.max(0, healGlow - dt * 1.3);
  healedEl.style.opacity = healGlow.toFixed(2);
  if (flaskCount.textContent !== String(player.flasks)) flaskCount.textContent = String(player.flasks);
  flaskEl.classList.toggle('empty', !player.flasks);
  // His own moves.
  const a = c.attack;
  if (c.serial !== h.serial) {
    h.serial = c.serial;
    h.cut = false;
    if (a?.dodge) s?.roll();
    if (a?.jump) s?.jump();
  }
  if (a && !a.dodge && !a.flinch && !a.parry && !a.jump) {
    // The rush of air leads the blow by a moment.
    if (!h.cut && c.t >= a.hit[0] - 0.1) {
      h.cut = true;
      s?.swing(a.heavy, a.strike ? 0.45 : 1);
    }
  }
  if (hero && hero.steps !== h.steps) {
    h.steps = hero.steps;
    if (!a) s?.step(player.speed > 3 ? 0.55 : 0.34, 0, player.speed > 3);
  }
  if (player.armed !== h.draw) {
    h.draw = player.armed;
    s?.blade(player.armed);
  }
  if (player.alive !== h.alive) {
    h.alive = player.alive;
    if (!player.alive) s?.toll();
  }
  // The enemies', from where each one is.
  for (const e of level.enemies) {
    let m = heardOf.get(e);
    if (!m) heardOf.set(e, (m = { steps: 0, cuts: 0, swings: 0, alive: !e.gone, engaged: false, idle: 3 + Math.random() * 9 }));
    const at = placed(e.pos);
    const big = e.kind.boss ? 1.6 : 1;
    if (e.steps !== m.steps) {
      m.steps = e.steps;
      if (at.gain > 0.05) s?.step(at.gain * 0.6 * big, at.pan, true, e.kind.scale);
    }
    // Plates shifting as he winds up: something to hear before the blow.
    if (e.swings !== m.swings) {
      m.swings = e.swings;
      s?.shift(at.gain, at.pan);
      if (Math.random() < (e.kind.boss ? 0.5 : 0.7)) s?.say(e, voiceOf(e), 'strike', at.gain, at.pan);
    }
    const cuts = e.cuts;
    if (cuts > m.cuts) s?.swing(true, at.gain * big * (e.kicking ? 0.45 : 1), at.pan);
    m.cuts = cuts;
    // He has seen the hero; or he stands there moaning.
    if (e.engaged !== m.engaged) {
      m.engaged = e.engaged;
      if (e.engaged && e.alive) s?.say(e, voiceOf(e), 'notice', Math.max(at.gain, 0.35) * big, at.pan);
    }
    if (e.type === 'soldier' && e.alive && !e.engaged && (m.idle -= dt) < 0) {
      m.idle = 6 + Math.random() * 12;
      s?.say(e, 'dead', 'idle', at.gain, at.pan);
    }
    if (e.alive !== m.alive) {
      m.alive = e.alive;
      if (!e.alive) {
        s?.say(e, voiceOf(e), 'die', at.gain * big, at.pan);
        level.slain(e);
      }
    }
  }
  for (const e of level.events) {
    if (e === 'light') {
      s?.fire();
      banner('Bonfire lit', 2.6);
    } else if (e === 'rest') s?.fire();
    else if (e === 'seated') openMenu('fire');
    else if (e === 'gate') s?.fog();
    else if (e === 'gather') {
      s?.gather();
      banner('Embers recovered', 1.8);
    } else if (e === 'won') {
      s?.victory();
      banner(`${level.boss!.name.split(',')[0]} has fallen`, 5.5);
    } else if (e === 'burst') eruption();
  }
  if (level.events.length) keep();
  level.events.length = 0;
  const f = site.nearFire;
  const fireAt = f.d < 20 ? placed(f.p) : { gain: 0, pan: 0 };
  s?.ambience(dt, { gain: Math.min(1, 3.2 / Math.max(f.d, 1)) ** 1.5 * (f.d < 20 ? 1 : 0), pan: fireAt.pan }, level.inside);
  if (!s) return;
  const boss = level.boss;
  if (boss?.alive && !level.inside && player.pos.distanceTo(boss.pos) < 45) s.music.near();
  s.music.update(player.alive && level.inside && !!boss?.alive, !!boss?.roused && boss.alive);
}

const bannerEl = $('banner');
let bannerFor = 0;
function banner(text: string, seconds: number) {
  bannerEl.firstElementChild!.textContent = text;
  bannerEl.classList.add('show');
  bannerFor = seconds;
}

/** Fire running out over the ground. */
const ringShape = new THREE.RingGeometry(0.45, 1, 64, 4).rotateX(-Math.PI / 2);
{
  // Brightest just behind its edge, fading to nothing inwards and unevenly round.
  const at = ringShape.attributes.position;
  const glow = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) {
    const r = Math.hypot(at.getX(i), at.getZ(i));
    const a = Math.atan2(at.getZ(i), at.getX(i));
    const k = (r > 0.95 ? 0 : ((r - 0.45) / 0.45) ** 2) * (0.75 + 0.25 * Math.sin(a * 9) * Math.sin(a * 5 + 1));
    glow.set([k, k * k * 0.42, k * k * k * 0.12], i * 3);
  }
  ringShape.setAttribute('color', new THREE.BufferAttribute(glow, 3));
}
const ring = new THREE.Mesh(
  ringShape,
  new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
);
ring.visible = false;
let ringT = 9;
let ringTo = 4;
function ringStep(dt: number) {
  ringT += dt;
  const k = ringT / 0.45;
  ring.visible = k < 1;
  if (!ring.visible) return;
  ring.scale.setScalar(ringTo * (1 - (1 - k) ** 2) + 0.1);
  (ring.material as THREE.MeshBasicMaterial).opacity = 1 - k;
}

/** The fire breaks out of the boss: it throws back anyone standing close. */
function eruption() {
  const b = level.boss!;
  const at = placed(b.pos);
  sound?.eruption(at.gain, at.pan);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    fx.embers(hitAt.set(b.pos.x + Math.sin(a) * 0.5, b.pos.y + 1.1, b.pos.z + Math.cos(a) * 0.5), new THREE.Vector3(Math.sin(a) * 2.2, 0.8, Math.cos(a) * 2.2), 34, 1.6, 2.2);
    fx.sparks(hitAt, new THREE.Vector3(Math.sin(a), 0.4, Math.cos(a)), 14, 1.1);
  }
  fx.flash(hitAt.set(b.pos.x, b.pos.y + 1.2, b.pos.z), 5, 0.7);
  fx.dust(hitAt.set(b.pos.x, b.pos.y, b.pos.z), 14, 1.5, 7);
  player.shake = 0.16;
  const { damage, reach } = b.burst;
  ring.position.set(b.pos.x, b.pos.y + 0.25, b.pos.z);
  ringT = 0;
  ringTo = reach;
  // (It runs along the ground: a jump clears it.)
  if (!player.combat.airborne && player.pos.distanceTo(b.pos) < reach && player.hurt(damage, b.pos)) sound?.hurt('fire');
}

const eA = new THREE.Vector3();
const eB = new THREE.Vector3();
const eNow = SWEEP_K.map(() => new THREE.Vector3());
const pA = new THREE.Vector3();
const pB = new THREE.Vector3();
const hudEl = $('hud');
const healthEl = $('health-fill');
const bossEl = $('boss');
const bossFill = $('boss-fill');
const bossName = $('boss-name');
const embersEl = $('embers');
const embersCount = $('embers-count');
const useEl = $('use');
const useText = $('use-text');
const darkEl = $('dark');
const foesEl = $('foes');
const foeBars: HTMLElement[] = [];
let shownEmbers = 0;
const onScreen = new THREE.Vector3();
const diedEl = $('died');
const hurtEl = $('hurt');

// ---- what feet, bodies and heavy weapons do to the ground

const groundAt = new THREE.Vector3();
let heroSteps = 0;
let heroSerial = -1;
let heroRolled = 0;
let heroUp = false;
let heroDown = false;
let scraped = 0;
const down = new WeakMap<Enemy, { steps: number; fell: boolean; gone: boolean; scrape: number; slid: number; up: boolean }>();
function dustStep(dt: number) {
  const c = player.combat;
  const hero = player.heroAnimation!;
  const moving = player.speed > 3;
  if (hero.steps !== heroSteps) {
    heroSteps = hero.steps;
    if (moving && !c.attack) fx.dust(groundAt.copy(player.pos), 1, 0.34, 0.25);
  }
  if (c.serial !== heroSerial) {
    heroSerial = c.serial;
    heroRolled = c.attack?.dodge ? 1 : 0;
    if (heroRolled) fx.dust(groundAt.copy(player.pos), 4, 0.55, 1);
  }
  // Off the ground, and down again.
  if (c.airborne !== heroUp) {
    heroUp = c.airborne;
    const hard = !heroUp && !!c.attack?.heavy;
    fx.dust(groundAt.copy(player.pos), heroUp ? 3 : hard ? 12 : 6, hard ? 0.95 : 0.6, hard ? 1.9 : 1);
    if (!heroUp) sound?.land(hard);
    if (hard) player.shake = Math.max(player.shake, 0.09);
  }
  // Coming down on his shoulder, half way through the roll.
  if (heroRolled === 1 && c.attack?.dodge && c.t > 0.38) {
    heroRolled = 2;
    fx.dust(groundAt.copy(player.pos), 6, 0.7, 1.1);
  }
  if (player.alive) heroDown = false;
  else if (!heroDown && hero.fallen > 1.4) {
    heroDown = true;
    sound?.fall();
    fx.dust(groundAt.copy(player.pos), 8, 0.9, 1.4);
    fx.stain(player.pos.x, player.pos.z, 0.8, [0.46, 0.17, 0.14]);
  }
  scraped = Math.max(0, scraped - dt);
  for (const e of level.enemies) {
    let m = down.get(e);
    if (!m) down.set(e, (m = { steps: e.steps, fell: false, gone: false, scrape: -1, slid: -1, up: false }));
    if (!e.root.visible) continue;
    const size = e.kind.scale;
    if (e.steps !== m.steps) {
      m.steps = e.steps;
      if (e.kind.boss || e.kind.tall) fx.dust(groundAt.copy(e.pos), 1, 0.4 * size, 0.3);
    }
    if (e.gliding > 5.5 && !e.airborne) {
      // Sliding: the ground is torn up behind her, and burns.
      const back = new THREE.Vector3(-Math.sin(e.facing), 0, -Math.cos(e.facing));
      groundAt.copy(e.pos).addScaledVector(back, 0.3).y += 0.05;
      fx.dust(groundAt, 1.2, 0.55, 0.7);
      fx.embers(groundAt, back.clone().setY(0.35), 3, 0.7, 0.9);
      fx.sparks(groundAt, back.setY(0.3), 1.5, 0.6);
      if (m.slid !== e.swings) {
        m.slid = e.swings;
        const at = placed(e.pos);
        sound?.ground(at.gain, at.pan);
      }
    }
    // Off the ground, and down again.
    const up = e.airborne;
    if (up !== m.up) {
      m.up = up;
      if (e.alive) {
        fx.dust(groundAt.copy(e.pos), up ? 6 : 12, (up ? 0.6 : 0.85) * size, up ? 1 : 1.8);
        if (!up) {
          fx.embers(groundAt.setY(e.pos.y + 0.1), new THREE.Vector3(0, 0.5, 0), 26, 1.6, 1.2);
          const at = placed(e.pos);
          sound?.ground(at.gain * size, at.pan);
          player.shake = Math.max(player.shake, 0.06 * at.gain);
        }
      }
    }
    if (e.alive) m.fell = m.gone = false;
    else if (!m.fell && e.middle < 0.42 * size) {
      m.fell = true;
      const at = placed(e.pos);
      sound?.fall(at.gain, at.pan, size);
      fx.dust(groundAt.copy(e.pos), 9, 0.9 * size, 1.5, e.kind.flesh === 'ash' ? [0.4, 0.29, 0.2] : undefined);
      if (e.kind.flesh === 'cinder') fx.embers(groundAt.setY(e.pos.y + 0.5), new THREE.Vector3(0, 0.6, 0), 90, 1.6, 3.5);
      if (e.kind.flesh === 'blood') fx.stain(e.pos.x, e.pos.z, 0.8, [0.46, 0.17, 0.14]);
    } else if (m.fell && !m.gone && e.going) {
      // He goes to ash before he is taken away.
      m.gone = true;
      for (let i = -1; i < 2; i++) fx.dust(groundAt.set(e.pos.x + i * 0.5, e.pos.y + 0.1, e.pos.z - i * 0.2), 5, 1.1 * size, 0.5, [0.4, 0.29, 0.2], 0.4);
      fx.embers(groundAt.copy(e.pos).setY(e.pos.y + 0.3), new THREE.Vector3(0, 0.4, 0), 16, 1, 2.5);
    }
    if (!e.cutting || !e.bladeSegment(eA, eB)) continue;
    streaks.add(e, e.kind.streak, eA, eB);
    if (e.kind.boss) fx.embers(pB.lerpVectors(eA, eB, 0.3 + Math.random() * 0.7), new THREE.Vector3(), 1.5, 0.5, 1);
    // A blade that meets the ground throws it up.
    if (!scraped && eB.y < heightAt(eB.x, eB.z) + 0.1) {
      scraped = 0.09;
      groundAt.set(eB.x, heightAt(eB.x, eB.z) + 0.04, eB.z);
      fx.dust(groundAt, 3, 0.5 * size, 1);
      if (e.swings !== m.scrape) {
        // (Heard once a swing.)
        m.scrape = e.swings;
        const at = placed(groundAt);
        sound?.ground(at.gain * size * 0.8, at.pan);
      }
      fx.sparks(groundAt, new THREE.Vector3(0, 0.5, 0), 7, 0.7);
    }
  }
}

/** The enemies: their moves, their blades against the hero, and the bars. */
function enemyStep(dt: number) {
  const before = level.enemies.map((e) => e.swings);
  player.combat.hunted = false;
  for (const e of level.enemies) {
    e.update(dt, player);
    if (!e.root.visible) {
      e.sweep = null;
      continue;
    }
    // Neither walks, rolls nor lunges into the other.
    if (e.alive && player.alive && !player.walkTo) player.keepFrom(e.pos.x, e.pos.z, e.gap);
    strike(e);
  }
  level.settle(before);
  player.lockables = level.targets;
  bars();
}

/** One enemy's blade against the hero. */
function strike(e: Enemy) {
  if (!e.bladeSegment(eA, eB)) return;
  SWEEP_K.forEach((k, i) => eNow[i].lerpVectors(eA, eB, k));
  // (Jumped over: it may still catch him if he comes down on it.)
  const dmg = e.low && player.combat.airborne ? 0 : e.swingLive;
  player.combat.hunted ||= e.engaged && e.alive;
  if (dmg && player.alive) {
    // The hero's body: a capsule from the knees to the head.
    // In a jump it is higher, and the legs are drawn up: a low blow goes by under him.
    const up = player.heroAnimation?.lift ?? 0;
    pA.copy(player.pos).y += 0.4 + up * 1.5;
    pB.copy(player.pos).y += 1.65 + up;
    const r = 0.36;
    let d = e.kicking ? 9 : segSegDist(eA, eB, pA, pB, hitAt);
    if (e.sweep && !e.kicking) for (let i = 0; i < SWEEP_K.length && d > r; i++) d = Math.min(d, segSegDist(e.sweep[i], eNow[i], pA, pB, hitAt));
    if (d <= r || closeIn(e.pos, e.facing, player.pos, CLOSE + e.gap - 1 + e.stretch)) {
      // Mid-roll the blade passes through him; the swing is spent all the same.
      const turned = !e.kicking && player.parries(e.pos);
      const hurt = !turned && player.hurt(dmg, e.pos);
      e.landed(hurt);
      if (hurt && e.kicking) player.combat.spend(24);
      if (turned) {
        player.combat.parried();
        e.parried();
        sound?.parry();
        hitStop = 0.16;
        player.shake = 0.07;
        const fwd = new THREE.Vector3(Math.sin(player.facing), 0, Math.cos(player.facing));
        // Half way up his own blade, turned to meet the other.
        player.heroAnimation!.bladeSegment(bladeA, bladeB);
        hitAt.lerpVectors(bladeA, bladeB, 0.5).addScaledVector(fwd, 0.06);
        fx.sparks(hitAt, fwd.multiplyScalar(0.25), 46, 1.1);
        fx.flash(hitAt, 0.9, 0.8);
      }
      if (hurt) {
        sound?.hurt(e.kicking ? 'foot' : 'blade');
        hitStop = 0.1;
        const way = new THREE.Vector3(player.pos.x - e.pos.x, 0, player.pos.z - e.pos.z).normalize();
        hitAt.copy(player.pos).addScaledVector(way, -0.25).y += 1.2;
        if (e.kicking) fx.dust(hitAt, 3, 0.4, 0.8);
        else {
          if (e.sweep) way.multiplyScalar(0.5).add(pB.copy(eB).sub(e.sweep[SWEEP_K.length - 1]).setY(0).normalize().multiplyScalar(0.7));
          fx.wound('blood', hitAt, way, 0.9);
          fx.sparks(hitAt, way, 8, 0.6);
        }
      }
    }
  }
  e.sweep ??= SWEEP_K.map(() => new THREE.Vector3());
  eNow.forEach((v, i) => e.sweep![i].copy(v));
}

/** Health and stamina, the boss's bar, the small ones over the others' heads, and what he carries. */
function bars() {
  const boss = level.boss;
  bossEl.hidden = !(boss && boss.engaged && level.inside && boss.alive && player.alive);
  if (boss && !bossEl.hidden) {
    hintEl.classList.add('gone');
    if (bossName.textContent !== boss.name) bossName.textContent = boss.name;
    bossFill.style.width = `${((boss.hp / boss.maxHp) * 100).toFixed(1)}%`;
  }
  let n = 0;
  for (const e of level.enemies) {
    if (e === boss || !e.alive || !e.root.visible || !(player.locked === e || (e.engaged && e.hp < e.maxHp))) continue;
    onScreen.set(e.pos.x, e.pos.y + 2.05 * e.kind.scale, e.pos.z).project(camera);
    if (onScreen.z > 1 || Math.abs(onScreen.x) > 1 || Math.abs(onScreen.y) > 1) continue;
    let b = foeBars[n];
    if (!b) {
      b = document.createElement('div');
      b.append(document.createElement('i'));
      foesEl.append(b);
      foeBars.push(b);
    }
    n++;
    b.style.display = '';
    b.style.transform = `translate(${((onScreen.x * 0.5 + 0.5) * view.w).toFixed(1)}px, ${((0.5 - onScreen.y * 0.5) * view.h).toFixed(1)}px)`;
    (b.firstChild as HTMLElement).style.width = `${((e.hp / e.maxHp) * 100).toFixed(1)}%`;
  }
  for (; n < foeBars.length; n++) foeBars[n].style.display = 'none';

  const lt = player.locked as Enemy | null;
  lockMark.visible = !!lt;
  if (lt) lockMark.position.set(lt.pos.x, lt.pos.y + 1.25 * (lt.kind?.scale ?? 1), lt.pos.z);
  lockBtn?.classList.toggle('on', !!lt);
  hudEl.style.setProperty('--health', String(player.maxHp / 100));
  hudEl.style.setProperty('--stamina', String(player.combat.staminaMax / 100));
  healthEl.style.width = `${((player.hp / player.maxHp) * 100).toFixed(1)}%`;
  diedEl.classList.toggle('show', !player.alive);
  hurtEl.style.opacity = player.hurtFlash.toFixed(2);
  darkEl.style.opacity = level.dark.toFixed(2);
  useEl.hidden = !level.use;
  if (level.use && useText.textContent !== level.use.text) useText.textContent = level.use.text;
  if (level.embers !== shownEmbers) {
    if (level.embers > shownEmbers) {
      embersEl.classList.remove('up');
      void embersEl.offsetWidth; // so the flash starts again
      embersEl.classList.add('up');
    }
    shownEmbers = level.embers;
    embersCount.textContent = String(shownEmbers);
  }
}

function combatStep(dt: number) {
  const c = player.combat;
  const hero = player.heroAnimation;
  dummy.update(dt);
  ringStep(dt);
  fx.update(dt);
  streaks.age(dt);
  if (!hero) return;
  hero.bladeSegment(bladeA, bladeB);
  SWEEP_K.forEach((k, i) => sweepNow[i].lerpVectors(bladeA, bladeB, k));
  const a = c.attack;
  // The trail shows while the cut is live (a little either side of it).
  // (Not for a punch: no blade.)
  const live = !!a && !a.strike && !a.bare && c.t >= a.hit[0] - 0.04 && c.t <= a.hit[1] + 0.03;
  if (live) streaks.add(player, STREAKS.hero, bladeA, bladeB);
  if (c.canHit) {
    // Test the blade against each target: now, and the paths each part of
    // it (hilt to tip) swept since the last frame, so a fast cut cannot pass
    // through between frames.
    const targets: { axis: (a: THREE.Vector3, b: THREE.Vector3) => void; r: number; base: THREE.Vector3; close?: number; foe?: Enemy; hit: (dir: THREE.Vector3) => void }[] = [
      { axis: (a, b) => dummy.axis(a, b), r: dummy.radius, base: dummy.base, hit: (dir) => dummy.hit(dir, a!.heavy ? 1.8 : 1) },
    ];
    for (const e of level.targets) {
      if (!e.alive || !e.root.visible) continue;
      targets.push({ axis: (a, b) => e.axis(a, b), r: e.radius, base: e.pos, close: CLOSE + e.gap - 1, foe: e, hit: () => e.hurt(a!.damage * player.might, a!.heavy, a!.push, player.pos) });
    }
    for (const tg of targets) {
      tg.axis(axA, axB);
      const r = tg.r;
      let d = segSegDist(bladeA, bladeB, axA, axB, hitAt);
      if (hadBlade && d > r) {
        const p = new THREE.Vector3();
        for (let i = 0; i < SWEEP_K.length; i++) {
          const di = segSegDist(sweepPrev[i], sweepNow[i], axA, axB, p);
          if (di < d) {
            d = di;
            hitAt.copy(p);
          }
        }
      }
      // (Coming down on someone right under him, the blade may pass over a head it should not.)
      const above = a!.over && c.t > a!.hit[0] + 0.08 ? 0.75 : 0;
      if (d > r && !closeIn(player.pos, player.facing, tg.base, (tg.close ?? CLOSE) + above)) continue;
      // (One sweep strikes everyone it reaches.)
      c.hitDone = true;
      const where = placed(tg.base);
      const deep = !!tg.foe?.open;
      const dir = new THREE.Vector3(Math.sin(player.facing), 0, Math.cos(player.facing));
      tg.hit(dir.clone());
      const blocked = !!tg.foe?.blocked;
      if (blocked) {
        // On the shield.
        tg.foe!.blocked = false;
        sound?.shield(!!tg.foe!.kind.tall, a!.heavy, 0.95, where.pan);
      } else if (a!.strike) sound?.punch(a!.heavy, 0.95, where.pan);
      else sound?.hit(struckOf(tg.foe), a!.heavy || deep, 0.95, where.pan);
      if (tg.foe?.alive) sound?.say(tg.foe, voiceOf(tg.foe), 'hurt', blocked ? 0.4 : 0.9, where.pan);
      // The burst on the target's surface, on the hero's side.
      // (Where the blade met him, if it did; it shows past the hero's shoulder.)
      const side = new THREE.Vector3(hitAt.x - tg.base.x, 0, hitAt.z - tg.base.z).addScaledVector(dir, -0.12);
      if (side.lengthSq() > 1 || side.lengthSq() < 1e-4) side.copy(dir).negate();
      side.setLength(r * 0.8);
      hitAt.set(tg.base.x + side.x, THREE.MathUtils.clamp(hitAt.y, tg.base.y + 0.8, tg.base.y + 1.4 * (tg.foe?.kind.scale ?? 1.2)), tg.base.z + side.z);
      const hard = deep ? 1.6 : a!.heavy ? 1 : 0.6;
      if (blocked) {
        hitAt.addScaledVector(dir, -0.3);
        const back = dir.clone().multiplyScalar(-0.5);
        fx.sparks(hitAt, back, 26 * hard, 0.9);
        fx.flash(hitAt, 0.8, 0.7);
        if (tg.foe!.kind.tall) fx.splinters(hitAt, back, 12 * hard);
      } else if (a!.strike || a!.bare) {
        // A fist or a boot: only what it knocks off him.
        fx.dust(hitAt, 3, 0.35, 0.7, undefined, 0.15);
        if (tg.foe?.kind.flesh === 'cinder') fx.embers(hitAt, dir, 8);
      } else {
        // It flies the way the blade was going.
        const cut = sweepNow[SWEEP_K.length - 1].clone().sub(sweepPrev[SWEEP_K.length - 1]);
        if (cut.lengthSq() < 1e-6) cut.copy(dir);
        cut.normalize().multiplyScalar(0.75).addScaledVector(dir, 0.4);
        cut.y *= 0.5;
        fx.wound(tg.foe?.kind.flesh ?? 'wood', hitAt, cut, hard);
        // Iron under the blade.
        if (tg.foe?.kind.shield) fx.sparks(hitAt, cut.multiplyScalar(0.6), 8 * hard, 0.6);
      }
      if (!a!.strike && !a!.bare) c.bite = BITE;
      hitStop = Math.max(hitStop, deep ? 0.2 : a!.heavy ? 0.12 : 0.07);
      player.shake = a!.heavy ? 0.09 : 0.04;
    }
  }
  sweepNow.forEach((v, i) => sweepPrev[i].copy(v));
  hadBlade = true;

  enemyStep(dt);
  dustStep(dt);
  streaks.draw();
  soundStep(dt);

  const f = Math.max(0, c.stamina) / c.staminaMax;
  staminaEl.style.width = `${(f * 100).toFixed(1)}%`;
  staminaBar.classList.toggle('empty', c.winded);
  if (c.refused) {
    c.refused = false;
    sound?.no();
    staminaBar.classList.remove('refused');
    void staminaBar.offsetWidth;
    staminaBar.classList.add('refused');
  }
  if (c.winded !== wasWinded) {
    wasWinded = c.winded;
    if (c.winded) sound?.winded();
  }
}

let sinceFit = 1;
/** Stops the game's own clock (the automated checks drive it themselves). */
let paused = false;
/** One step of play. */
function play(dt: number, from: Input) {
  player.update(dt, from);
  level.update(dt, from.consumeUse());
  combatStep(dt);
}

/** How long a shadow lies on flat ground for each metre of height (see `aim`), and which enemies cast one now. */
const SHADOW_LENGTH = (120 * Math.hypot(SUN_DIR.x, SUN_DIR.z)) / (120 * SUN_DIR.y + 45);
/** An enemy's meshes, and which of them cast a shadow at all. */
const figures = new WeakMap<Enemy, { mesh: THREE.Object3D; casts: boolean }[]>();
const seen = new THREE.Frustum();
const seenM = new THREE.Matrix4();
const body = new THREE.Sphere();

/** Enemies out of sight are not drawn, nor are shadows that would fall where none are shown. */
function showFigures() {
  camera.updateMatrixWorld();
  seen.setFromProjectionMatrix(seenM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  for (const e of level.enemies) {
    let list = figures.get(e);
    if (!list) {
      list = [];
      for (const root of [e.root, e.cape?.mesh]) root?.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) list!.push({ mesh: o, casts: o.castShadow });
      });
      figures.set(e, list);
    }
    // (Room for a lunge, a raised sword, or lying at full length.)
    const k = e.kind.scale;
    body.center.set(e.pos.x, e.pos.y + k, e.pos.z);
    body.radius = 3 * k;
    const near = q.shadows && castsInto(player.pos, q.shadowDistance / 2, SHADOW_LENGTH, e.pos, 1.2, 2.2 * k);
    const shown = near || seen.intersectsSphere(body);
    for (const { mesh, casts } of list) {
      // (By layer, not `visible`: that says which arms and armour are his.)
      if (shown) mesh.layers.enable(0);
      else mesh.layers.disable(0);
      mesh.castShadow = casts && near;
    }
  }
}

/** The lights go where he goes. */
function aim() {
  // Shadows follow the hero, snapped to texels so they do not shimmer.
  const texel = q.shadowDistance / q.shadowMapSize;
  const fx = Math.round(player.pos.x / texel) * texel;
  const fz = Math.round(player.pos.z / texel) * texel;
  sun.target.position.set(fx, player.pos.y, fz);
  sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 120);
  // The real sun is low on the horizon; the shadow light comes a little
  // higher so shadows stay readable rather than stretching for 50 m.
  sun.position.y += 45;

  fill.target.position.set(player.pos.x, player.pos.y + 1, player.pos.z);
  fill.position.copy(camera.position);
  fill.position.y += 3;
}

function frame(now: number) {
  requestAnimationFrame(frame);
  const realDt = (now - last) / 1000;
  // Has the screen been turned? Asked now and then, whether or not we were told.
  if ((sinceFit += realDt) > 0.2) {
    sinceFit = 0;
    fitView();
  }
  let dt = Math.min(realDt, 0.05);
  // Hit-stop: the world almost freezes for a moment when a blow lands.
  if (hitStop > 0) {
    hitStop -= realDt;
    dt *= 0.06;
  }
  last = now;
  const t = now / 1000;

  if (framing) player.updateCamera(dt);
  else if (!paused && !menu.open) play(dt, input);
  site.update(dt, t, player.pos);
  if (bannerFor > 0 && (bannerFor -= realDt) <= 0) bannerEl.classList.remove('show');
  effects.update(dt, t, camera);
  sky.material.uniforms.uTime.value = t;
  sky.mesh.position.copy(camera.position);
  if (grassMat) grassMat.userData.uTime.value = t;

  aim();

  // Draw only the grass patches near the camera.
  for (const g of grassPatches) {
    const c = g.boundingSphere!.center;
    g.visible = Math.hypot(c.x - camera.position.x, c.z - camera.position.z) < q.grassRange + g.boundingSphere!.radius;
  }

  leaveOutSpecks(camera, view.h, touch ? 6 : 4);
  if (q.shadows) {
    const half = q.shadowDistance / 2;
    castNear(player.pos, half, SHADOW_LENGTH, shadowsOn);
  }
  if (level) showFigures();

  // Feet on the ground.
  feet.begin();
  feet.add(player.pos, 0.62 * (1 - 0.7 * Math.min(1, player.heroAnimation?.lift ?? 0)));
  if (level) for (const e of level.enemies) if (e.root.visible) feet.add(e.pos, 0.66 * e.kind.scale * (e.alive ? 1 : 1.5));
  feet.end();
  mist.update(t, camera);
  eye.update(realDt, camera, renderer);
  if (post && q.rays) {
    sunAt.copy(SUN_DIR).multiplyScalar(500).add(camera.position).project(camera);
    const off = Math.max(Math.abs(sunAt.x), Math.abs(sunAt.y));
    post.setSun(sunAt.x / 2 + 0.5, sunAt.y / 2 + 0.5, sunAt.z < 1 ? 1 - THREE.MathUtils.smoothstep(off, 1, 1.6) : 0);
  }

  renderer.info.reset();
  if (post) post.render(t);
  else renderer.render(scene, camera);

  frames++;
  // Real time, not the capped game step, so slow devices are measured truly.
  acc += realDt;
  if (acc >= 0.5) {
    const fps = frames / acc;
    const ms = (acc / frames) * 1000;
    fpsEl.textContent = `${Math.round(fps)} FPS`;
    fpsEl.className = fps >= 50 ? 'good' : fps >= 30 ? 'ok' : 'bad';
    const info = renderer.info.render;
    detailEl.textContent =
      `${ms.toFixed(1)} ms · ${auto ? 'Auto→' : ''}${tierName[tier]}\n` +
      `res ${pixelRatio.toFixed(2)}x · ${shadowsOn ? 'shadows' : q.shadows ? 'few shadows' : 'no shadows'}${bloomOn ? ' · bloom' : ''}\n` +
      `${info.calls} draws · ${(info.triangles / 1000).toFixed(0)}k tris`;
    adapt(fps);
    frames = 0;
    acc = 0;
  }
}

function begin(from: Save | null = null) {
  const title = $('title');
  title.classList.add('gone');
  setTimeout(() => (title.style.display = 'none'), 1300);
  $('hud').hidden = false;
  document.body.classList.add('playing');
  if (touch) document.body.classList.add('touch');
  markQuality();
  hintEl.textContent = touch
    ? 'Left thumb: move · right thumb: look · Roll to dodge · Parry as the blow lands · Flask to heal · Lock to face an enemy · Follow the fires'
    : 'WASD move · Shift run · Space roll · X jump · F parry · C kick · E heal · Q or middle click lock on · Esc menu · left click light · right click heavy · follow the fires';
  if (heroError) {
    hintEl.textContent = `Knight model did not load (${heroError}). Trying again…`;
  } else setTimeout(() => hintEl.classList.add('gone'), 7000);
  if (touch) {
    document.documentElement.requestFullscreen?.().catch(() => {});
    (screen.orientation as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined)
      ?.lock?.('landscape')
      .catch(() => {});
  }
  startSound();
  if (from) level.resume(from);
  input = new Input(canvas);
  startCamera();
  startMenu();
  useOptions();
  last = performance.now();
  requestAnimationFrame(frame);
}

// Going on, or beginning anew (asked twice, as it lets the old game go).
const saved = readSave();
const newBtn = $<HTMLButtonElement>('new-game');
const saveLine = $('save-line');
startBtn.addEventListener('click', () => begin(saved), { once: true });
let cameFrom: HTMLElement | null = null;
for (const pane of ['controls', 'settings'] as const) {
  const b = $<HTMLButtonElement>(`title-${pane}`);
  b.addEventListener('click', () => {
    cameFrom = b;
    menu.enter('title', pane);
  });
}
// The first screen by keyboard: up and down between its lines, Escape out of the menu.
addEventListener('keydown', (e) => {
  if (input) return;
  if (menu.open) {
    if (e.code === 'Escape') menu.escape();
    return;
  }
  const by = e.code === 'ArrowDown' || e.code === 'KeyS' ? 1 : e.code === 'ArrowUp' || e.code === 'KeyW' ? -1 : 0;
  if (!by) return;
  e.preventDefault();
  const lines = [...document.querySelectorAll<HTMLButtonElement>('#title-menu button')].filter((b) => !b.hidden && !b.disabled);
  const at = lines.indexOf(document.activeElement as HTMLButtonElement);
  lines[(at + by + lines.length + (at < 0 && by < 0 ? 1 : 0)) % lines.length]?.focus();
});
let sure = 0;
newBtn.addEventListener('click', () => {
  if (startBtn.disabled) return;
  if (!sure) {
    newBtn.textContent = 'Erase and start over?';
    sure = window.setTimeout(() => {
      sure = 0;
      newBtn.textContent = 'New game';
    }, 4000);
    return;
  }
  clearTimeout(sure);
  newBtn.disabled = startBtn.disabled = true;
  dropSave();
  begin();
});

function fitView() {
  if (!measureView()) return;
  camera.aspect = view.w / view.h;
  camera.updateProjectionMatrix();
  post?.setSize(view.w, view.h);
}
addEventListener('resize', fitView);

markQuality();
useOptions();
load().catch((e) => {
  console.error(e);
  page.cinderfallStuck?.('Could not start: ' + (e instanceof Error ? e.message : String(e)));
});

// For automated checks.
(window as unknown as { __hr: unknown }).__hr = {
  get player() {
    return player;
  },
  get dummy() {
    return dummy;
  },
  get enemy() {
    return level?.enemies.find((e) => e.type === 'paladin') ?? null;
  },
  get level() {
    return level;
  },
  play,
  set paused(v: boolean) {
    paused = v;
  },
  camera,
  scene,
  get sound() {
    return sound;
  },
  Sound,
  ATTACKS,
  renderer,
  begin,
};
