import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { buildSword, HAND_AT, GRIP_R } from './sword';

// The hero: the 3D model made from your A-pose picture, animated in code.
// The model came with a skeleton but no motion, so idle, walk and run are
// computed here every frame from the bones. Rotations are given in the
// character's own space (x right, y up, z forward) and converted into each
// bone's parent space, so the code does not depend on how the bones' own
// axes happen to point.

const UP = new THREE.Vector3(0, 1, 0);
/** Where the grip sits relative to the wrist joint, in metres. */
const GRIP_DOWN = 0.085;
const GRIP_IN = 0.035;
const GRIP_FWD = 0.02;

interface Joint {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
  /** Parent's world rotation in the rest pose, relative to the character. */
  parentRest: THREE.Quaternion;
  parentRestInv: THREE.Quaternion;
}

export class Hero {
  readonly root = new THREE.Group();
  private model: THREE.Object3D | null = null;
  private joints = new Map<string, Joint>();
  private phase = 0;
  private time = 0;
  private sword: THREE.Group;
  private tmpQ = new THREE.Quaternion();
  private tmpQ2 = new THREE.Quaternion();
  /** Pose adjustments that turn the A-pose into a relaxed stance. */
  private base = new Map<string, THREE.Quaternion>();
  ready = false;
  private restAnkleY: number | null = null;
  private animSpeed = 0;
  private bodyY = 0;
  private tmpV = new THREE.Vector3();

  private ankleY(name: string): number {
    const j = this.joints.get(name);
    if (!j) return 0;
    j.bone.getWorldPosition(this.tmpV);
    return this.root.worldToLocal(this.tmpV).y;
  }

  constructor(textureSize: number) {
    this.sword = buildSword(textureSize);
  }

  async load(url: string, onProgress?: (f: number) => void): Promise<void> {
    const glb = await fetchAsGlb(url, onProgress);
    const gltf = await new GLTFLoader().parseAsync(glb, '');
    const model = gltf.scene;
    model.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        const m = mesh.material as THREE.MeshStandardMaterial;
        // The armour is metal; the texture's metal map already says where.
        m.envMapIntensity = 2.2;
        // The metal map reads almost everything as metal, which turns the
        // model black under a dark sky; let the albedo show through.
        m.metalness = 0.55;
      }
    });
    this.root.add(model);
    this.model = model;
    model.updateMatrixWorld(true);

    const rootInv = new THREE.Quaternion();
    model.getWorldQuaternion(rootInv).invert();
    model.traverse((o) => {
      const b = o as THREE.Bone;
      if (!b.isBone) return;
      const parentRest = new THREE.Quaternion();
      b.parent!.getWorldQuaternion(parentRest);
      parentRest.premultiply(rootInv);
      this.joints.set(b.name, {
        bone: b,
        rest: b.quaternion.clone(),
        parentRest,
        parentRestInv: parentRest.clone().invert(),
      });
    });

    this.computeBasePose();
    this.applyPose(0, 0);
    model.updateMatrixWorld(true);
    this.attachSword();
    this.ready = true;
  }

  /** Character-space rotation `q` → rotation to pre-apply in the bone's parent space. */
  private toParent(j: Joint, q: THREE.Quaternion, out: THREE.Quaternion) {
    return out.copy(j.parentRestInv).multiply(q).multiply(j.parentRest);
  }

  private dirOf(a: string, b: string): THREE.Vector3 {
    const pa = new THREE.Vector3();
    const pb = new THREE.Vector3();
    this.joints.get(a)!.bone.getWorldPosition(pa);
    this.joints.get(b)!.bone.getWorldPosition(pb);
    this.root.worldToLocal(pa);
    this.root.worldToLocal(pb);
    return pb.sub(pa).normalize();
  }

  private computeBasePose() {
    // Bring each arm down from the A-pose to hang by the side, elbows slightly bent.
    for (const side of ['Left', 'Right'] as const) {
      const s = side === 'Left' ? 1 : -1;
      const arm = `${side}Arm`;
      const fore = `${side}ForeArm`;
      if (!this.joints.has(arm) || !this.joints.has(fore)) continue;
      const cur = this.dirOf(arm, fore);
      // Which way is "out"? Use the sign of the current direction's x.
      const outX = Math.sign(cur.x) || s;
      // Just clear of the armour at the hips, not held out.
      const target = new THREE.Vector3(outX * 0.1, -1, 0.04).normalize();
      this.base.set(arm, new THREE.Quaternion().setFromUnitVectors(cur, target));
    }
    // Legs: the A-pose stands wide; bring each thigh under the hip.
    for (const side of ['Left', 'Right'] as const) {
      const up = `${side}UpLeg`;
      const knee = `${side}Leg`;
      if (!this.joints.has(up) || !this.joints.has(knee)) continue;
      const cur = this.dirOf(up, knee);
      const target = new THREE.Vector3(Math.sign(cur.x) * 0.015, -1, 0).normalize();
      this.base.set(up, new THREE.Quaternion().setFromUnitVectors(cur, target));
    }
  }

  private setJoint(name: string, q: THREE.Quaternion | null) {
    const j = this.joints.get(name);
    if (!j) return;
    const b = this.base.get(name);
    // Character-space: first the base pose, then the animation.
    this.tmpQ2.identity();
    if (b) this.tmpQ2.copy(b);
    if (q) this.tmpQ2.premultiply(q);
    this.toParent(j, this.tmpQ2, this.tmpQ);
    j.bone.quaternion.copy(this.tmpQ).multiply(j.rest);
  }

  private euler = new THREE.Euler();
  private qx(x: number, y = 0, z = 0) {
    return new THREE.Quaternion().setFromEuler(this.euler.set(x, y, z));
  }

  /**
   * Walk and run from keyframed gait curves (joint angles in degrees over one
   * stride, taken from human gait data), so the knee, ankle and hip move in
   * the right order instead of as plain sine waves.
   * Character faces +z: a thigh swinging forward is rotation -x, a knee
   * bending is +x, toes lifting is -x.
   */
  private applyPose(speed: number, dt: number) {
    const moving = Math.min(speed / 1.2, 1);
    const run = smooth01((speed - 2.4) / 1.8);
    // Strides per second (one stride = a step with each foot).
    const cadence = lerp(0.62 + speed * 0.2, 1.25 + speed * 0.06, run);
    if (moving > 0.02) this.phase = (this.phase + dt * cadence) % 1;
    this.time += dt;
    const breathe = Math.sin(this.time * 1.6) * (1 - moving);
    const D = Math.PI / 180;
    // Amplitude grows from a short step at low speed to a full stride.
    const amp = moving * lerp(Math.min(0.55 + speed * 0.24, 1), 1, run);

    for (const [side, off] of [
      ['Left', 0],
      ['Right', 0.5],
    ] as const) {
      const t = (this.phase + off) % 1;
      const hip = lerp(curve(WALK_HIP, t), curve(RUN_HIP, t), run) * amp;
      const knee = lerp(curve(WALK_KNEE, t), curve(RUN_KNEE, t), run) * amp + 3;
      const ankle = lerp(curve(WALK_ANKLE, t), curve(RUN_ANKLE, t), run) * amp;
      // Feet fall close to one line under the body when walking, as people do;
      // the armour's wide hips otherwise make him walk with his legs apart.
      const inward = (2.5 + moving * 3.5) * D * (side === 'Left' ? -1 : 1);
      this.setJoint(`${side}UpLeg`, this.qx(-hip * D, 0, inward));
      this.setJoint(`${side}Leg`, this.qx(knee * D));
      // Keep the sole level with the ground: undo thigh and knee, then add ankle.
      this.setJoint(`${side}Foot`, this.qx((hip - knee - ankle) * D * 0.85));
    }

    // Arms swing against the legs: the left arm comes forward with the right leg.
    const lt = this.phase;
    const armAmp = moving * lerp(16, 32, run) * D;
    const leftSwing = -Math.cos(lt * Math.PI * 2) * armAmp;
    this.setJoint('LeftArm', this.qx(-leftSwing, 0, breathe * 0.02));
    this.setJoint('LeftForeArm', this.qx(-(lerp(14, 75, run * moving) * D + Math.max(0, leftSwing) * 0.5)));
    // Sword arm: steadier, elbow a little bent to carry the weight.
    // When running the sword is carried low and trailing, not pumped.
    const rightSwing = Math.cos(lt * Math.PI * 2) * armAmp * lerp(0.45, 0.25, run);
    this.setJoint('RightArm', this.qx(-rightSwing + run * moving * 0.14, 0, -breathe * 0.02 - run * moving * 0.08));
    this.setJoint('RightForeArm', this.qx(-(lerp(22, 30, run * moving) * D + Math.max(0, rightSwing) * 0.3)));

    // Body: slight lean, the pelvis turns with the forward leg, shoulders counter it.
    const lean = moving * lerp(3, 9, run) * D;
    const turn = Math.sin(lt * Math.PI * 2) * moving * lerp(5, 8, run) * D;
    const tilt = Math.sin(lt * Math.PI * 4) * moving * 2.5 * D * (1 - run * 0.5);
    this.setJoint('Hips', this.qx(0, turn, tilt));
    this.setJoint('Spine', this.qx(lean * 0.5 + breathe * 0.015, -turn * 0.6, -tilt * 0.6));
    this.setJoint('Spine01', this.qx(lean * 0.3 + breathe * 0.01, -turn * 0.5, -tilt * 0.4));
    this.setJoint('Spine02', this.qx(lean * 0.2, -turn * 0.4, 0));
    this.setJoint('neck', this.qx(-lean * 0.6, turn * 0.3, 0));
    this.setJoint('Head', this.qx(-lean * 0.4 + Math.sin(this.time * 0.4) * 0.02 * (1 - moving), turn * 0.2, 0));

    // Keep the standing foot on the ground: drop or raise the whole body so
    // the lower ankle sits at its standing height. This also gives the natural
    // rise and fall of the hips over a stride.
    if (this.model) {
      this.model.position.y = 0;
      this.root.updateMatrixWorld(true);
      // A soft minimum of the two ankles, so the hand-over from one standing
      // foot to the other is a curve, not a corner.
      const a = this.ankleY('LeftFoot');
      const b = this.ankleY('RightFoot');
      const k = 0.025;
      const lo = Math.min(a, b) - k * Math.log(1 + Math.exp(-Math.abs(a - b) / k));
      if (this.restAnkleY === null) {
        this.restAnkleY = lo;
        this.bodyY = 0;
      }
      const target = this.restAnkleY - lo;
      // Follow quickly but never jump.
      this.bodyY = dt > 0 ? this.bodyY + (target - this.bodyY) * (1 - Math.exp(-dt * 18)) : target;
      this.model.position.y = this.bodyY + breathe * 0.004;
    }
  }

  private attachSword() {
    const hand = this.joints.get('RightHand')?.bone;
    const fore = this.joints.get('RightForeArm')?.bone;
    if (!hand || !fore) {
      this.root.add(this.sword);
      this.sword.position.set(-0.35, 0.9, 0.2);
      return;
    }
    const wrist = new THREE.Vector3();
    const elbow = new THREE.Vector3();
    hand.getWorldPosition(wrist);
    fore.getWorldPosition(elbow);
    const along = wrist.clone().sub(elbow).normalize();
    // Grip sits in the palm, a hand's width past the wrist.
    // Grip in the palm: down past the wrist, then in towards the body (the
    // palm of a hanging arm faces the thigh) and a little forward, where the
    // curled fingers would close round it.
    const local = this.root.worldToLocal(wrist.clone());
    const inward = new THREE.Vector3(-Math.sign(local.x) || 1, 0, 0);
    const gripPos = this.root
      .worldToLocal(wrist.clone().addScaledVector(along, GRIP_DOWN))
      .addScaledVector(inward, GRIP_IN)
      .add(new THREE.Vector3(0, 0, GRIP_FWD));
    // Blade held low, pointing forward and down, as in the title art
    // (character space: +z is forward).
    const bladeDir = new THREE.Vector3(0.05, -0.55, 1).normalize();
    this.sword.quaternion.setFromUnitVectors(UP, bladeDir);
    // Edge facing forward: turn the flat of the blade towards the body.
    this.sword.rotateY(Math.PI / 2);
    // The sword's origin is the middle of the grip; the fist closes towards
    // the pommel end, so slide the sword forward along the blade.
    this.sword.position.copy(gripPos).addScaledVector(bladeDir, -HAND_AT * this.sword.scale.x);
    this.root.add(this.sword);
    this.root.updateMatrixWorld(true);

    // The model's hand is an open glove with no finger bones, so it cannot
    // close. Fold it away into the wrist and put a closed armoured fist round
    // the grip instead. The sword then follows the forearm.
    hand.scale.setScalar(0.001);
    const fist = buildFist(this.root, this.sword, local);
    this.sword.attach(fist);
    fore.attach(this.sword);
  }

  update(dt: number, speed: number) {
    if (!this.ready) return;
    // Ease the speed the animation sees, so starting, stopping and switching
    // between walk and run blend over a few frames instead of snapping.
    this.animSpeed += (speed - this.animSpeed) * (1 - Math.exp(-dt * 7));
    this.applyPose(this.animSpeed, dt);
  }
}

/**
 * The model is stored as a glTF JSON file with its binary data inlined as one
 * base64 data: URI (the artifact host serves .json but not .glb). The host's
 * security policy blocks fetching data: URIs, which is what the glTF loader
 * would do with it, so decode it here and hand the loader a GLB in memory.
 */
async function fetchAsGlb(url: string, onProgress?: (f: number) => void): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Hero model: HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 3_000_000;
  let text: string;
  if (res.body) {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      onProgress?.(Math.min(got / total, 1));
    }
    text = new TextDecoder().decode(await new Blob(chunks as BlobPart[]).arrayBuffer());
  } else {
    text = await res.text();
  }
  const json = JSON.parse(text);
  const uri: string = json.buffers?.[0]?.uri ?? '';
  const comma = uri.indexOf(',');
  if (!uri.startsWith('data:') || comma < 0) throw new Error('Hero model: no embedded buffer');
  const b64 = atob(uri.slice(comma + 1));
  const bin = new Uint8Array(b64.length);
  for (let i = 0; i < b64.length; i++) bin[i] = b64.charCodeAt(i);
  json.buffers[0] = { byteLength: bin.length };

  // GLB container: header, JSON chunk (padded with spaces), BIN chunk (padded with zeros).
  const enc = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = (enc.length + 3) & ~3;
  const binLen = (bin.length + 3) & ~3;
  const out = new ArrayBuffer(12 + 8 + jsonLen + 8 + binLen);
  const dv = new DataView(out);
  const u8 = new Uint8Array(out);
  dv.setUint32(0, 0x46546c67, true); // 'glTF'
  dv.setUint32(4, 2, true);
  dv.setUint32(8, out.byteLength, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, 0x4e4f534a, true); // 'JSON'
  u8.set(enc, 20);
  u8.fill(0x20, 20 + enc.length, 20 + jsonLen);
  const binAt = 20 + jsonLen;
  dv.setUint32(binAt, binLen, true);
  dv.setUint32(binAt + 4, 0x004e4942, true); // 'BIN'
  u8.set(bin, binAt + 8);
  return out;
}

/** A stand-in figure if the model cannot load (old phone, no network). */
export function placeholderHero(): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x4a4845, metalness: 0.7, roughness: 0.5 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.1, 6, 12), mat);
  body.position.y = 0.9;
  body.castShadow = true;
  g.add(body);
  return g;
}

// Gait curves: [stride fraction, degrees]. 0 = this foot touches down.
// Walk: stance until about 0.6, then swing.
const WALK_HIP: [number, number][] = [[0, 24], [0.15, 18], [0.5, -11], [0.6, -5], [0.72, 16], [0.88, 26], [1, 24]];
const WALK_KNEE: [number, number][] = [[0, 3], [0.15, 15], [0.4, 4], [0.6, 32], [0.71, 52], [0.86, 20], [1, 3]];
const WALK_ANKLE: [number, number][] = [[0, 0], [0.08, -6], [0.4, 9], [0.6, -16], [0.72, 2], [1, 0]];
// Run: short stance (to about 0.35), then a long swing with the heel tucked high.
const RUN_HIP: [number, number][] = [[0, 26], [0.15, 10], [0.35, -18], [0.45, -14], [0.7, 30], [0.85, 40], [1, 26]];
const RUN_KNEE: [number, number][] = [[0, 22], [0.12, 40], [0.33, 16], [0.5, 80], [0.62, 105], [0.8, 70], [0.92, 30], [1, 22]];
const RUN_ANKLE: [number, number][] = [[0, 4], [0.12, 14], [0.33, -22], [0.5, -8], [1, 4]];

/** Smooth (Catmull-Rom) interpolation through looping keyframes. */
function curve(keys: [number, number][], t: number): number {
  const n = keys.length - 1; // last key repeats the first
  let i = 0;
  while (i < n - 1 && t > keys[i + 1][0]) i++;
  const [t1, v1] = keys[i];
  const [t2, v2] = keys[i + 1];
  const v0 = keys[(i - 1 + n) % n][1];
  const v3 = keys[(i + 2) % n === 0 ? 1 : (i + 2) % n][1];
  const u = (t - t1) / (t2 - t1 || 1);
  const u2 = u * u;
  const u3 = u2 * u;
  return 0.5 * (2 * v1 + (-v0 + v2) * u + (2 * v0 - 5 * v1 + 4 * v2 - v3) * u2 + (-v0 + 3 * v1 - 3 * v2 + v3) * u3);
}
function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}
function smooth01(x: number) {
  const t = Math.min(Math.max(x, 0), 1);
  return t * t * (3 - 2 * t);
}

/**
 * A closed gauntlet fist round the sword grip, built in the hero's space:
 * four curled fingers ringing the grip, the back of the hand reaching up to
 * the wrist, and the thumb across the fingers.
 */
function buildFist(root: THREE.Object3D, sword: THREE.Object3D, wristLocal: THREE.Vector3): THREE.Group {
  const mat = new THREE.MeshStandardMaterial({ color: 0x4a3e34, metalness: 0.55, roughness: 0.45, envMapIntensity: 2.2 });
  const plate = new THREE.MeshStandardMaterial({ color: 0x6a5c50, metalness: 0.8, roughness: 0.32, envMapIntensity: 2.2 });
  const s = sword.scale.x;
  const toRoot = (v: THREE.Vector3) => root.worldToLocal(sword.localToWorld(v));
  const centre = toRoot(new THREE.Vector3(0, HAND_AT, 0));
  const axis = toRoot(new THREE.Vector3(0, HAND_AT + 1, 0)).sub(centre).normalize();
  // From the grip towards the wrist, square to the grip.
  const toWrist = wristLocal.clone().sub(centre);
  const reach = toWrist.length();
  const up = toWrist.clone().addScaledVector(axis, -toWrist.dot(axis)).normalize();
  const side = new THREE.Vector3().crossVectors(axis, up).normalize();
  const basis = new THREE.Matrix4().makeBasis(side, axis, up);
  const fist = new THREE.Group();
  fist.position.copy(centre);
  fist.quaternion.setFromRotationMatrix(basis);
  // Fist space: y along the grip (towards the blade), z towards the wrist.
  const gripR = GRIP_R * s;
  // A capsule from a to b: one finger bone.
  const bone = (a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) => {
    const d = b.clone().sub(a);
    const c = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(d.length() - r, 0.001), 4, 10), m);
    c.position.copy(a).add(b).multiplyScalar(0.5);
    c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    fist.add(c);
  };
  // Fingers wrap the grip: angle 0 is the palm side (towards the wrist, +z),
  // growing over the outside (+x), under the grip and back to the palm.
  const at = (deg: number, r: number, y: number) =>
    new THREE.Vector3(Math.sin((deg * Math.PI) / 180) * r, y, Math.cos((deg * Math.PI) / 180) * r);
  for (let i = 0; i < 4; i++) {
    const y = 0.034 - i * 0.0225;
    const t = 0.0118 - i * 0.0007;
    const R = gripR + t * 0.95;
    const joints = [at(40, R + 0.006, y), at(130, R, y), at(215, R, y), at(290, R * 0.92, y)];
    for (let k = 0; k < 3; k++) bone(joints[k], joints[k + 1], t, k === 0 ? plate : mat);
    // Knuckle.
    const kn = new THREE.Mesh(new THREE.SphereGeometry(t * 1.15, 10, 8), plate);
    kn.position.copy(joints[0]);
    fist.add(kn);
  }
  // Back of the hand: a rounded plate from the knuckles up to the wrist.
  const len = Math.max(reach, 0.05);
  const palm = new THREE.Mesh(new RoundedBoxGeometry(0.042, 0.094, len, 3, 0.014), mat);
  palm.position.set(0.006, 0.0, len / 2 + gripR * 0.6);
  fist.add(palm);
  const back = new THREE.Mesh(new RoundedBoxGeometry(0.012, 0.084, len * 0.8, 2, 0.005), plate);
  back.position.set(0.028, 0.0, len / 2 + 0.01);
  fist.add(back);
  // Thumb: from the palm, folded over the index finger towards the guard.
  bone(new THREE.Vector3(-0.022, 0.03, 0.03), new THREE.Vector3(-0.026, 0.055, -0.004), 0.0125, plate);
  bone(new THREE.Vector3(-0.026, 0.055, -0.004), new THREE.Vector3(-0.012, 0.058, -0.03), 0.011, mat);
  fist.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  root.add(fist);
  root.updateMatrixWorld(true);
  return fist;
}
