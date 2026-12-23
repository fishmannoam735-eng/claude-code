import * as THREE from 'three';
import { TIERS, guessTier, isAutoQuality, isTouchDevice, type Tier } from './quality';
import { makeSky, makeEnvironment, SUN_DIR, FOG_COLOR } from './sky';
import { buildTerrain } from './terrain';
import { buildProps, GRASS_RANGE } from './props';
import { mergeStatic, chunkInstances } from './merge';
import { buildEffects } from './effects';
import { Hero, placeholderHero } from './hero';
import { Input } from './input';
import { Player } from './player';
import { buildPost, type Post } from './post';
import { Dummy, Burst, Trail, segSegDist } from './arena';
import { Enemy, BODY_GAP } from './enemy';
import { START } from './terrain';
import { Sound } from './sound';
import { ATTACKS } from './combat';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

const tier: Tier = guessTier();
const auto = isAutoQuality();
const q = { ...TIERS[tier] };
const touch = isTouchDevice();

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
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = q.shadows;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.info.autoReset = false;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(FOG_COLOR, q.fogDensity);
const camera = new THREE.PerspectiveCamera(touch ? 62 : 55, innerWidth / innerHeight, 0.1, 1400);

// ---------------------------------------------------------------- loading

const bar = $('progress-bar');
const startBtn = $<HTMLButtonElement>('start');
const setProgress = (f: number) => (bar.style.width = `${Math.round(f * 100)}%`);

$('controls-hint').textContent = touch
  ? 'Left thumb: move (push to the edge to run) · Right thumb: look · Buttons: light (press again for a combo) and heavy attack (fists with the sword sheathed), roll, parry, kick, drink from the flask, lock on to an enemy, draw or sheathe the sword'
  : 'WASD: move · Shift: run · Mouse: look · Left click / J: light attack (again: combo) · Right click / K: heavy attack · Space: roll · F: parry · C: kick · E: drink from the flask · Q / middle click: lock on · M: sound · R: draw or sheathe the sword (sheathed, you fight with your fists)';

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
let enemy: Enemy | null = null;
const burst = new Burst();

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
const trail = new Trail();

async function load() {
  // Each step yields so the progress bar can paint.
  sky = makeSky(true);
  scene.add(sky.mesh);
  scene.environment = makeEnvironment(renderer);
  scene.environmentIntensity = 0.9;
  setProgress(0.08);
  await nextFrame();

  // Light: a low warm sun behind the haze, and a cold fill from the clouds.
  sun = new THREE.DirectionalLight(0xffc49a, 2.4);
  sun.castShadow = q.shadows;
  sun.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
  const sd = q.shadowDistance / 2;
  Object.assign(sun.shadow.camera, { left: -sd, right: sd, top: sd, bottom: -sd, near: 1, far: 260 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(0x6a7280, 0x3a322a, 1.1));
  // A soft fill from the camera's side so the hero reads against the bright
  // horizon instead of becoming a black cut-out. Casts no shadow.
  fill = new THREE.DirectionalLight(0xaab4c4, 1.4);
  scene.add(fill, fill.target);

  scene.add(buildTerrain(q));
  setProgress(0.3);
  await nextFrame();

  const props = buildProps(q);
  mergeStatic(props.root);
  chunkInstances(props.root);
  props.root.traverse((o) => {
    if (o.name === 'grass' && (o as THREE.InstancedMesh).isInstancedMesh) grassPatches.push(o as THREE.InstancedMesh);
  });
  scene.add(props.root);
  scene.add(lockMark);
  grassMat = props.grassMaterial;
  setProgress(0.55);
  await nextFrame();

  effects = buildEffects(q);
  scene.add(effects.group);
  setProgress(0.62);
  await nextFrame();

  // The hero.
  const heroUrl = new URL('models/hero.gltf.json', location.href).href;
  const mocapUrl = new URL('anim/mixamo.json', location.href).href;
  let hero = new Hero(q.textureSize);
  let heroObj: THREE.Object3D = hero.root;
  try {
    await hero.load(heroUrl, (f) => setProgress(0.62 + f * 0.3), mocapUrl);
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
        await h.load(heroUrl, undefined, mocapUrl);
        hero = h;
        heroError = '';
        renderer.compile(scene, camera);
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
  // A training dummy a few steps ahead of where you start.
  dummy = new Dummy(START.x + 0.4, START.z - 3.4);
  scene.add(dummy.group, burst.points, trail.mesh);
  // The first enemy, on guard by the chained wall to the north-west. He
  // loads in the background: the game starts without waiting for him.
  const foe = new Enemy();
  foe
    .load(new URL('models/enemy.gltf.json', location.href).href)
    .then(() => {
      foe.place(START.x - 5, START.z - 8, 0.4);
      scene.add(foe.root);
      renderer.compile(scene, camera);
      enemy = foe;
    })
    .catch((e) => console.warn('Enemy failed to load.', e));
  player = new Player(camera, heroObj, hero.ready ? hero : null);

  if (q.bloom || q.grade) post = buildPost(renderer, scene, camera, q.bloom);

  // Compile shaders now rather than on the first frames of play.
  player.update(0.016, new Input(document.createElement('canvas')));
  renderer.compile(scene, camera);
  setProgress(1);

  startBtn.disabled = false;
  startBtn.textContent = touch ? 'Tap to begin' : 'Begin';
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
      localStorage.setItem('hr.quality', b.dataset.q!);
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
const minRatio = Math.min(0.6, maxRatio);
let ceiling = maxRatio;
const tierName: Record<Tier, string> = { low: 'Low', medium: 'Medium', high: 'High' };

function adapt(fps: number) {
  // Only in Auto. Called twice a second. Step down quickly when the frame rate
  // sags (a phone heating up slows down after a while), and remember the level
  // that was too much so it never climbs back to it and see-saws.
  if (!auto) return;
  if (cooldown > 0) {
    cooldown--;
    return;
  }
  if (fps < 55) {
    lowFor++;
    highFor = 0;
  } else if (fps > 58.5) {
    highFor++;
    lowFor = 0;
  } else {
    lowFor = highFor = 0;
  }
  if (lowFor >= 3) {
    lowFor = 0;
    cooldown = 4;
    ceiling = Math.min(ceiling, pixelRatio - 0.05);
    if (pixelRatio > minRatio + 0.01) setRatio(Math.max(minRatio, pixelRatio - 0.15));
    else if (bloomOn) {
      bloomOn = false;
      post?.setBloom(false);
    } else if (shadowsOn) {
      shadowsOn = false;
      sun.castShadow = false;
    }
  } else if (highFor >= 20 && pixelRatio + 0.1 <= ceiling) {
    highFor = 0;
    cooldown = 4;
    setRatio(pixelRatio + 0.1);
  }
}

function setRatio(r: number) {
  pixelRatio = r;
  renderer.setPixelRatio(r);
  post?.setSize(innerWidth, innerHeight);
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
function closeIn(from: THREE.Vector3, facing: number, to: THREE.Vector3) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const d = Math.hypot(dx, dz);
  if (d > CLOSE) return false;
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

// Sound. Browsers allow it only once the player has pressed something, so it
// starts with the game.
let sound: Sound | null = null;
let muted = localStorage.getItem('hr.muted') === '1';
const muteBtn = $('mute');
function showMute() {
  muteBtn.textContent = muted ? 'Sound off' : 'Sound on';
  muteBtn.classList.toggle('on', !muted);
}
function toggleMute() {
  muted = !muted;
  localStorage.setItem('hr.muted', muted ? '1' : '0');
  sound?.setMuted(muted);
  showMute();
}
muteBtn.addEventListener('click', toggleMute);
addEventListener('keydown', (e) => {
  if (e.code === 'KeyM' && !e.repeat) toggleMute();
});
showMute();
function startSound() {
  try {
    const ctx = new AudioContext();
    sound = new Sound(ctx);
    sound.setMuted(muted);
    sound.wind();
    // A phone stops the sound when the game goes to the background (or a
    // call comes in): silent while away, back on return or the next touch.
    document.addEventListener('visibilitychange', () => void (document.hidden ? ctx.suspend() : ctx.resume()));
    addEventListener('pointerdown', () => ctx.state !== 'running' && !document.hidden && void ctx.resume());
  } catch (e) {
    console.warn('No sound.', e);
  }
}

/** What each thing was doing last frame, to tell when a sound is due. */
const heard = { serial: 0, cut: false, steps: 0, draw: true, alive: true, eSteps: 0, eCut: false, eSwings: 0, eAlive: true };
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
  }
  if (a && !a.dodge && !a.flinch && !a.parry) {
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
    if (!player.alive) s?.fall(true);
  }
  // The enemy's, from where he is.
  if (!enemy) return;
  const at = placed(enemy.pos);
  if (enemy.steps !== h.eSteps) {
    h.eSteps = enemy.steps;
    s?.step(at.gain * 0.6, at.pan, true);
  }
  // Plates shifting as he winds up: something to hear before the blow.
  if (enemy.swings !== h.eSwings) {
    h.eSwings = enemy.swings;
    s?.swing(true, at.gain * 0.3, at.pan);
  }
  const live = enemy.swingLive > 0;
  if (live && !h.eCut) s?.swing(true, at.gain, at.pan);
  h.eCut = live;
  if (enemy.alive !== h.eAlive) {
    h.eAlive = enemy.alive;
    if (!enemy.alive) {
      s?.fall(false, at.gain, at.pan);
      player.refill();
    }
  }
}

const eA = new THREE.Vector3();
const eB = new THREE.Vector3();
const eNow = SWEEP_K.map(() => new THREE.Vector3());
const ePrev = SWEEP_K.map(() => new THREE.Vector3());
let eHad = false;
const pA = new THREE.Vector3();
const pB = new THREE.Vector3();
const healthEl = $('health-fill');
const bossEl = $('boss');
const bossFill = $('boss-fill');
const diedEl = $('died');
const hurtEl = $('hurt');

/** The enemy: his move, his blade against the hero, and the bars. */
function enemyStep(dt: number) {
  if (player.respawned) enemy?.reset();
  if (enemy && !player.lockables.length) player.lockables = [enemy];
  if (enemy) {
    enemy.update(dt, player);
    // Neither walks, rolls nor lunges into the other.
    if (enemy.alive && player.alive) player.keepFrom(enemy.pos.x, enemy.pos.z, BODY_GAP);
    const dmg = enemy.swingLive;
    if (enemy.bladeSegment(eA, eB)) {
      SWEEP_K.forEach((k, i) => eNow[i].lerpVectors(eA, eB, k));
      if (dmg && player.alive) {
        // The hero's body: a capsule from the knees to the head.
        pA.copy(player.pos).y += 0.4;
        pB.copy(player.pos).y += 1.65;
        const r = 0.36;
        let d = segSegDist(eA, eB, pA, pB, hitAt);
        if (eHad) for (let i = 0; i < SWEEP_K.length && d > r; i++) d = Math.min(d, segSegDist(ePrev[i], eNow[i], pA, pB, hitAt));
        if (d <= r || closeIn(enemy.pos, enemy.facing, player.pos)) {
          // Mid-roll the blade passes through him; the swing is spent all the same.
          const turned = player.parries(enemy.pos);
          const hurt = !turned && player.hurt(dmg, enemy.pos);
          enemy.landed(hurt);
          if (turned) {
            player.combat.parried();
            enemy.parried();
            sound?.parry();
            hitStop = 0.16;
            player.shake = 0.07;
            const fwd = new THREE.Vector3(Math.sin(player.facing), 0, Math.cos(player.facing));
            hitAt.copy(player.pos).addScaledVector(fwd, 0.6).y += 1.35;
            burst.emit(hitAt, fwd.multiplyScalar(0.3), 34);
          }
          if (hurt) {
            sound?.hurt();
            hitStop = 0.1;
            burst.emit(hitAt.copy(player.pos).setY(player.pos.y + 1.2), new THREE.Vector3(0, 0.4, 0), 14);
          }
        }
      }
      eNow.forEach((v, i) => ePrev[i].copy(v));
      eHad = true;
    }
    bossEl.hidden = !((enemy.engaged || player.locked === enemy) && enemy.alive && player.alive);
    if (!bossEl.hidden) hintEl.classList.add('gone');
    bossFill.style.width = `${((enemy.hp / enemy.maxHp) * 100).toFixed(1)}%`;
  }
  const lt = player.locked;
  lockMark.visible = !!lt;
  if (lt) lockMark.position.set(lt.pos.x, lt.pos.y + 1.25, lt.pos.z);
  lockBtn?.classList.toggle('on', !!lt);
  healthEl.style.width = `${((player.hp / player.maxHp) * 100).toFixed(1)}%`;
  diedEl.classList.toggle('show', !player.alive);
  hurtEl.style.opacity = player.hurtFlash.toFixed(2);
}

function combatStep(dt: number) {
  const c = player.combat;
  const hero = player.heroAnimation;
  dummy.update(dt);
  burst.update(dt);
  if (!hero) return;
  hero.bladeSegment(bladeA, bladeB);
  SWEEP_K.forEach((k, i) => sweepNow[i].lerpVectors(bladeA, bladeB, k));
  const a = c.attack;
  // The trail shows while the cut is live (a little either side of it).
  // (Not for a punch: no blade.)
  const live = !!a && !a.strike && !a.bare && c.t >= a.hit[0] - 0.04 && c.t <= a.hit[1] + 0.03;
  trail.update(dt, live, bladeA, bladeB);
  if (c.canHit) {
    // Test the blade against each target: now, and the paths each part of
    // it (hilt to tip) swept since the last frame, so a fast cut cannot pass
    // through between frames.
    const targets: { axis: (a: THREE.Vector3, b: THREE.Vector3) => void; r: number; base: THREE.Vector3; hit: (dir: THREE.Vector3) => void }[] = [
      { axis: (a, b) => dummy.axis(a, b), r: dummy.radius, base: dummy.base, hit: (dir) => dummy.hit(dir, c.attack!.heavy ? 1.8 : 1) },
    ];
    if (enemy?.alive) targets.push({ axis: (a, b) => enemy!.axis(a, b), r: enemy.radius, base: enemy.pos, hit: () => enemy!.hurt(c.attack!.damage, c.attack!.heavy, c.attack!.push, player.pos) });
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
      if (d > r && !closeIn(player.pos, player.facing, tg.base)) continue;
      c.hitDone = true;
      const where = placed(tg.base);
      const deep = tg.base === enemy?.pos && enemy.open;
      if (a!.strike) sound?.punch(a!.heavy, 0.9, where.pan);
      else sound?.hit(tg.base === dummy.base ? 'wood' : 'metal', a!.heavy, 0.9, where.pan);
      const dir = new THREE.Vector3(Math.sin(player.facing), 0, Math.cos(player.facing));
      tg.hit(dir.clone());
      // The burst on the target's surface, on the hero's side.
      hitAt.set(tg.base.x - dir.x * r, THREE.MathUtils.clamp(hitAt.y, tg.base.y + 0.8, tg.base.y + 1.8), tg.base.z - dir.z * r);
      burst.emit(hitAt, dir.multiplyScalar(-0.3), deep ? 44 : a!.heavy ? 30 : 16);
      hitStop = deep ? 0.2 : a!.heavy ? 0.12 : 0.07;
      player.shake = a!.heavy ? 0.09 : 0.04;
      break;
    }
  }
  sweepNow.forEach((v, i) => sweepPrev[i].copy(v));
  hadBlade = true;

  enemyStep(dt);
  soundStep(dt);

  const f = Math.max(0, c.stamina) / c.staminaMax;
  staminaEl.style.width = `${(f * 100).toFixed(1)}%`;
  staminaBar.classList.toggle('empty', c.stamina <= 0);
}

function frame(now: number) {
  requestAnimationFrame(frame);
  const realDt = (now - last) / 1000;
  let dt = Math.min(realDt, 0.05);
  // Hit-stop: the world almost freezes for a moment when a blow lands.
  if (hitStop > 0) {
    hitStop -= realDt;
    dt *= 0.06;
  }
  last = now;
  const t = now / 1000;

  player.update(dt, input);
  combatStep(dt);
  effects.update(dt, t, camera);
  sky.material.uniforms.uTime.value = t;
  sky.mesh.position.copy(camera.position);
  if (grassMat) grassMat.userData.uTime.value = t;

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

  // Draw only the grass patches near the camera.
  for (const g of grassPatches) {
    const c = g.boundingSphere!.center;
    g.visible = Math.hypot(c.x - camera.position.x, c.z - camera.position.z) < GRASS_RANGE + g.boundingSphere!.radius;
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
      `res ${pixelRatio.toFixed(2)}x · ${shadowsOn ? 'shadows' : 'no shadows'}${bloomOn ? ' · bloom' : ''}\n` +
      `${info.calls} draws · ${(info.triangles / 1000).toFixed(0)}k tris`;
    adapt(fps);
    frames = 0;
    acc = 0;
  }
}

function begin() {
  const title = $('title');
  title.classList.add('gone');
  setTimeout(() => (title.style.display = 'none'), 1300);
  $('hud').hidden = false;
  document.body.classList.add('playing');
  if (touch) document.body.classList.add('touch');
  markQuality();
  hintEl.textContent = touch
    ? 'Left thumb: move · right thumb: look · Roll to dodge · Parry as the blow lands · Flask to heal · Lock to face an enemy · Sword to draw or sheathe'
    : 'WASD move · Shift run · Space roll · F parry · C kick · E heal · Q or middle click lock on · left click light · right click heavy · R draw or sheathe';
  if (heroError) {
    hintEl.textContent = `Knight model did not load (${heroError}). Trying again…`;
  } else setTimeout(() => hintEl.classList.add('gone'), 7000);
  if (touch) {
    document.documentElement.requestFullscreen?.().catch(() => {});
    (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })
      .lock?.('landscape')
      .catch(() => {});
  }
  startSound();
  input = new Input(canvas);
  last = performance.now();
  requestAnimationFrame(frame);
}

startBtn.addEventListener('click', begin, { once: true });

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  post?.setSize(innerWidth, innerHeight);
});

load().catch((e) => {
  console.error(e);
  startBtn.textContent = 'Could not start: ' + (e instanceof Error ? e.message : String(e));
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
    return enemy;
  },
  get sound() {
    return sound;
  },
  Sound,
  ATTACKS,
  renderer,
  begin,
};
