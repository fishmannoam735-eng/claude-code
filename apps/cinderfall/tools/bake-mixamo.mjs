// Bake Mixamo FBX clips (downloaded "Without Skin", 30 fps, In Place) into
// public/anim/mixamo.json, the motion data the game plays on the knight.
//
//   node tools/bake-mixamo.mjs <folder with the .fbx files>
//
// For each clip it stores every bone's rotation per frame in the character's
// own space, plus the hips' movement. It also:
//  - takes out the clip's average body turn, so he faces the way he walks
//    (Mixamo's sword clips stand turned 30-40° to one side);
//  - starts each walk/run cycle as the left foot lands, so a walk and a run
//    can be blended stride for stride;
//  - cross-fades the end of each idle into its start, so it loops smoothly;
//  - measures how fast the planted foot moves (the clip's own ground speed),
//    so the game can play it at the speed that stops the feet sliding.
// The raw FBX files are Mixamo's and stay out of the repository.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';

// A clip downloaded with its character carries textures, which Node cannot
// load and the bake does not need: stand-in images that never arrive.
globalThis.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {} }) };

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = process.argv[2];
if (!dir) throw new Error('usage: node tools/bake-mixamo.mjs <fbx folder>');
const out = path.join(here, '../public/anim/mixamo.json');

const BONES = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head',
  'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand',
  'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase'];
// game name: [file, kind, idle loop window (frames, optional)]
const CLIPS = {
  idle: ['Idle', 'idle'],
  walk: ['Walking', 'cycle'],
  run: ['Running', 'cycle'],
  // Squared up: the clip runs with hips and chest turned well to the side.
  swordRun: ['Great_Sword_Run', 'cycle', undefined, true],
  // Played once (forward to sheathe on the back, backwards to draw).
  sheathe: ['Sheath_Great_Sword', 'once'],
  // Attacks, played once as filmed. Their feet already stand on the line of
  // the attack (left foot forward), so no turn is taken out.
  swordLight: ['Sword_Light', 'attack'],
  swordHeavy: ['Sword_Heavy', 'attack'],
  // The heavy now: the sword-and-shield pack's lunge, forehand then
  // backhand, two metres on (the Paladin's own, so the two match in pace).
  shieldHeavy: ['Shield_Heavy', 'attack'],
  // Struck down: falls back onto the ground. Played once, as filmed.
  death: ['Shield_Death', 'fall'],
  // Struck, but still standing: rocks back and catches himself.
  impact: ['Shield_Impact', 'attack'],
  hook: ['Right_Hook', 'attack'],
  uppercut: ['Uppercut', 'attack'],
  // Dodge rolls, from standing or walking and from a run. Mixamo's "in
  // place" takes their travel out only in part: it is put back (see below).
  roll: ['Stand_Roll', 'roll'],
  sprintRoll: ['Sprint_Roll', 'roll'],
};
const FPS = 30;
const FADE = 12;

const yawOf = (q) => {
  const [x, y, z, w] = q;
  return Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y));
};

function load(file) {
  const b = fs.readFileSync(path.join(dir, `${file}.fbx`));
  const obj = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
  const bone = {};
  obj.traverse((o) => { if (o.isBone) bone[o.name.replace(/^mixamorig\d*[:_]?/, '')] = o; });
  for (const n of BONES) if (!bone[n]) throw new Error(`${file}: no bone ${n}`);
  const rootInv = obj.getWorldQuaternion(new THREE.Quaternion()).invert();
  const grab = () => {
    obj.updateMatrixWorld(true);
    return {
      q: BONES.map((n) => rootInv.clone().multiply(bone[n].getWorldQuaternion(new THREE.Quaternion()))),
      p: BONES.map((n) => obj.worldToLocal(bone[n].getWorldPosition(new THREE.Vector3()))),
    };
  };
  const rest = grab();
  const clip = obj.animations[0];
  const mixer = new THREE.AnimationMixer(obj);
  mixer.clipAction(clip).play();
  const frames = [];
  for (let i = 0, n = Math.round(clip.duration * FPS); i < n; i++) {
    mixer.setTime(i / FPS);
    frames.push(grab());
  }
  return { rest, frames };
}

const r4 = (v) => Math.round(v * 1e4) / 1e4;
const r1 = (v) => Math.round(v * 10) / 10;
const I = (n) => BONES.indexOf(n);
let restOut = null;
const clipsOut = {};
for (const [name, [file, kind, win, square]] of Object.entries(CLIPS)) {
  const { rest, frames: raw } = load(file);
  restOut ??= { q: rest.q.flatMap((q) => q.toArray().map(r4)), p: rest.p.flatMap((p) => p.toArray().map(r1)) };
  let frames = raw;
  // Average turn of hips and chest, taken out. For a walk or run, the way
  // the feet travel decides it instead (the body can face off the line of
  // travel, as in the greatsword run): a planted foot slides straight back.
  let turn = frames.reduce((s, f) => s + (yawOf(f.q[I('Hips')].toArray()) + yawOf(f.q[I('Spine2')].toArray())) / 2, 0) / frames.length;
  // (A fall twists as it goes down: played as filmed.)
  if (kind === 'attack' || kind === 'roll' || kind === 'fall') turn = 0;
  if (kind === 'cycle') {
    let dx = 0, dz = 0;
    for (const k of [I('LeftToeBase'), I('RightToeBase')]) {
      const minY = Math.min(...frames.map((f) => f.p[k].y));
      frames.forEach((f, i) => {
        const g = frames[(i + 1) % frames.length];
        if (f.p[k].y < minY + 2 && g.p[k].y < minY + 2) { dx += f.p[k].x - g.p[k].x; dz += f.p[k].z - g.p[k].z; }
      });
    }
    turn = Math.atan2(dx, dz);
  }
  const fix = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -turn);
  frames = frames.map((f) => ({ q: f.q.map((q) => fix.clone().multiply(q)), p: f.p.map((p) => p.clone().applyQuaternion(fix)) }));
  if (square) {
    // Turn the body (hips, chest and arms; not the legs, nor the head, which
    // already looks ahead) to face the way he runs.
    const body = ['Hips', 'Spine', 'Spine1', 'Spine2', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand',
      'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand'].map(I);
    const off = frames.reduce((a, f) => a + (yawOf(f.q[I('Hips')].toArray()) + yawOf(f.q[I('Spine2')].toArray())) / 2, 0) / frames.length;
    // Turned about his own spine (hips to chest), not the vertical: he leans
    // into the run, and a turn about the vertical would swing that lean to
    // the side.
    frames = frames.map((f) => {
      const axis = f.p[I('Spine2')].clone().sub(f.p[I('Hips')]).normalize();
      const sq = new THREE.Quaternion().setFromAxisAngle(axis, -off);
      return { q: f.q.map((q, k) => (body.includes(k) ? sq.clone().multiply(q) : q)), p: f.p };
    });
    // Then settle the chest. Sideways: the average tilt goes and most of the
    // rocking from side to side with it. Forward: he leans into the run
    // much less than the clip does (UPRIGHT). The hips' twist with each
    // stride is damped too.
    const UPRIGHT = 18 * Math.PI / 180, ROCK = 0.3, TWIST = 0.4;
    const upOf = (f) => new THREE.Vector3(0, 1, 0).applyQuaternion(f.q[I('Spine2')]);
    const sideOf = (f) => { const u = upOf(f); return Math.atan2(u.x, u.y); };
    const side = frames.reduce((a, f) => a + sideOf(f), 0) / frames.length;
    const hipYaw = (f) => yawOf(f.q[I('Hips')].toArray());
    const hip0 = frames.reduce((a, f) => a + hipYaw(f), 0) / frames.length;
    const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
    frames = frames.map((f) => {
      const roll = side + (sideOf(f) - side) * (1 - ROCK);
      const st = new THREE.Quaternion().setFromAxisAngle(Z, roll).premultiply(new THREE.Quaternion().setFromAxisAngle(X, -UPRIGHT));
      const axis = f.p[I('Spine2')].clone().sub(f.p[I('Hips')]).normalize();
      const tw = new THREE.Quaternion().setFromAxisAngle(axis, -(hipYaw(f) - hip0) * (1 - TWIST));
      return { q: f.q.map((q, k) => (k === I('Hips') ? st.clone().multiply(tw).multiply(q) : body.includes(k) ? st.clone().multiply(q) : q)), p: f.p };
    });
    console.log(`${name.padEnd(10)} side tilt removed ${(side * 180 / Math.PI).toFixed(1)}°, stood up ${UPRIGHT * 180 / Math.PI}°`);
    console.log(`${name.padEnd(10)} body squared up by ${(-off * 180 / Math.PI).toFixed(0)}°`);
  }
  let speed = 0;
  if (kind === 'cycle') {
    // Start where the left foot is furthest ahead (about to land).
    const L = I('LeftToeBase'), R = I('RightToeBase');
    let s0 = 0;
    frames.forEach((f, i) => { if (f.p[L].z - f.p[R].z > frames[s0].p[L].z - frames[s0].p[R].z) s0 = i; });
    frames = frames.slice(s0).concat(frames.slice(0, s0));
    // Ground speed: how fast a planted foot moves back.
    const sp = [];
    for (const k of [L, R]) {
      const minY = Math.min(...frames.map((f) => f.p[k].y));
      frames.forEach((f, i) => {
        const g = frames[(i + 1) % frames.length];
        if (f.p[k].y < minY + 2 && g.p[k].y < minY + 2) sp.push((f.p[k].z - g.p[k].z) * FPS);
      });
    }
    sp.sort((a, b) => a - b);
    speed = sp[Math.floor(sp.length / 2)];
  } else if (kind === 'roll') {
    // Put the travel back. While a foot is planted it should stay still, so
    // however far it slides back, the body really went forward. In the air
    // (the roll itself, on the back and shoulders) the rate goes smoothly
    // from the one before to the one after.
    const feet = ['LeftFoot', 'LeftToeBase', 'RightFoot', 'RightToeBase'].map(I);
    const minY = feet.map((k) => Math.min(...frames.map((f) => f.p[k].y)));
    const rate = frames.slice(0, -1).map((f, i) => {
      const g = frames[i + 1];
      const d = feet.filter((k, j) => f.p[k].y < minY[j] + 4 && g.p[k].y < minY[j] + 4).map((k) => f.p[k].z - g.p[k].z);
      return d.length ? d.reduce((a, b) => a + b, 0) / d.length : null;
    });
    // The first and last planted steps hold out to the ends.
    const known = rate.map((r, i) => (r === null ? -1 : i)).filter((i) => i >= 0);
    const filled = rate.map((r, i) => {
      if (r !== null) return r;
      const a = known.filter((k) => k < i).pop(), b = known.find((k) => k > i);
      if (a === undefined) return rate[b];
      if (b === undefined) return rate[a];
      return rate[a] + ((rate[b] - rate[a]) * (i - a)) / (b - a);
    });
    let c = 0;
    const H0 = I('Hips');
    frames = frames.map((f, i) => {
      if (i > 0) c += filled[i - 1];
      return { q: f.q, p: f.p.map((p) => p.clone().add(new THREE.Vector3(0, 0, c))) };
    });
    const air = rate.filter((r) => r === null).length;
    console.log(`${name.padEnd(10)} travel ${(frames[frames.length - 1].p[H0].z - frames[0].p[H0].z).toFixed(0)} cm, ${air} of ${rate.length} steps in the air`);
  } else if (kind === 'idle') {
    // Loop: the frames after the window's end fade into its start.
    const end = win ?? frames.length - FADE;
    const src = frames;
    frames = src.slice(0, end).map((f, j) => {
      if (j >= FADE) return f;
      const g = src[end + j], u = j / FADE;
      return { q: f.q.map((q, k) => g.q[k].clone().slerp(q, u)), p: f.p.map((p, k) => g.p[k].clone().lerp(p, u)) };
    });
  }
  const H = I('Hips');
  clipsOut[name] = {
    frames: frames.length,
    speed: r1(speed),
    q: frames.flatMap((f) => f.q.flatMap((q) => q.toArray().map(r4))),
    hips: frames.flatMap((f) => [f.p[H].x - rest.p[H].x, f.p[H].y - rest.p[H].y, f.p[H].z - rest.p[H].z].map(r1)),
  };
  console.log(`${name.padEnd(10)} ${String(frames.length).padStart(4)} frames  turn removed ${(turn * 180 / Math.PI).toFixed(0)}°  ground speed ${speed.toFixed(0)} cm/s`);
}
fs.writeFileSync(out, JSON.stringify({ fps: FPS, bones: BONES, rest: restOut, clips: clipsOut }));
console.log('wrote', out, (fs.statSync(out).size / 1024).toFixed(0), 'KB');
