import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildSword, HAND_AT, GRIP_R } from './sword';

// The hero: the 3D model made from your A-pose picture, animated in code.
// The model came with a skeleton but no motion, so idle, walk and run are
// computed here every frame from the bones. Rotations are given in the
// character's own space (x right, y up, z forward) and converted into each
// bone's parent space, so the code does not depend on how the bones' own
// axes happen to point.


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
  private swordWrist = new THREE.Quaternion();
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
      const A = new THREE.Quaternion().setFromUnitVectors(cur, target);
      this.base.set(arm, A);
      // The forearm keeps its A-pose angle relative to the upper arm, which
      // leaves the hands sticking out; hang it straight down beside the thigh.
      const hand = `${side}Hand`;
      if (this.joints.has(hand)) {
        const foreCur = this.dirOf(fore, hand);
        const foreTarget = new THREE.Vector3(outX * 0.03, -1, 0.02).normalize();
        const Ainv = A.clone().invert();
        this.base.set(fore, new THREE.Quaternion().setFromUnitVectors(foreCur.clone().applyQuaternion(A).applyQuaternion(Ainv), foreTarget.applyQuaternion(Ainv)));
      }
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
  private qPool = Array.from({ length: 48 }, () => new THREE.Quaternion());
  private qNext = 0;
  private qx(x: number, y = 0, z = 0) {
    // Reuse a small ring of quaternions: this runs ~20 times a frame, and
    // fresh objects every frame make the garbage collector pause (stutter).
    const q = this.qPool[this.qNext];
    this.qNext = (this.qNext + 1) % this.qPool.length;
    return q.setFromEuler(this.euler.set(x, y, z));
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
    const cadence = lerp(0.5 + speed * 0.2, 1.2 + speed * 0.06, run);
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
    const armAmp = moving * lerp(16, 26, run) * D;
    // Running arms swing further back than forward (the swing is shifted
    // back), so the hand stays below the chest.
    const leftSwing = (-Math.cos(lt * Math.PI * 2) - run * 0.35) * armAmp;
    // Elbow bends a little more as the arm comes forward (smoothly, no corner).
    const fwd = Math.log(1 + Math.exp(leftSwing / 0.08)) * 0.08;
    this.setJoint('LeftArm', this.qx(-leftSwing, 0, breathe * 0.02));
    this.setJoint('LeftForeArm', this.qx(-(lerp(14, 62, run * moving) * D + fwd * lerp(0.5, 0.25, run))));
    // Sword arm: steadier, elbow a little bent to carry the weight.
    // When running the sword is carried low and trailing, not pumped.
    const rightSwing = Math.cos(lt * Math.PI * 2) * armAmp * lerp(0.45, 0.25, run);
    this.setJoint('RightArm', this.qx(-rightSwing + run * moving * 0.14, 0, -breathe * 0.02 - run * moving * 0.08));
    this.setJoint('RightForeArm', this.qx(-(lerp(22, 30, run * moving) * D + Math.max(0, rightSwing) * 0.3)));
    // Wrist turned so the blade points forward and down (worked out once in attachSword).
    this.setJoint('RightHand', this.swordWrist);

    // Body: slight lean, the pelvis turns with the forward leg, shoulders counter it.
    const lean = moving * lerp(3, 12, run) * D;
    const turn = Math.sin(lt * Math.PI * 2) * moving * lerp(3, 6, run) * D;
    // No side-to-side roll: with the heavy armour it reads as a waddle.
    const tilt = 0;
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
      // Running: a smooth bounce (low as each foot takes the weight, high in
      // the air between steps) instead of pinning a foot, which jerks.
      const step = (this.phase * 2 + 1) % 1; // 0 when a foot touches down
      const runY = -0.045 - Math.cos((step - 0.17) * Math.PI * 2) * 0.03;
      const want = lerp(target, runY, run * moving);
      this.bodyY = dt > 0 ? this.bodyY + (want - this.bodyY) * (1 - Math.exp(-dt * 18)) : want;
      this.model.position.y = this.bodyY + breathe * 0.004;
    }
  }

  /**
   * The model has no finger bones, so its glove is open. Bend the glove's
   * fingers in the mesh itself, once, round a bar across the palm, and put
   * the sword's grip in that bar. The sword then rides on the hand bone.
   */
  private attachSword() {
    const handJ = this.joints.get('RightHand');
    const foreJ = this.joints.get('RightForeArm');
    let mesh: THREE.SkinnedMesh | null = null;
    this.model?.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh && !mesh) mesh = o as THREE.SkinnedMesh;
    });
    const grip = handJ && foreJ && mesh ? curlHand(mesh, 'RightHand', 'RightForeArm', GRIP_R * this.sword.scale.x) : null;
    if (!grip || !handJ) {
      this.root.add(this.sword);
      this.sword.position.set(-0.3, 0.9, 0.2);
      return;
    }
    // Sword axes in the hand bone's space: blade along the bar towards the
    // thumb, edges in line with the fingers.
    const y = grip.axis.clone();
    const x = grip.along.clone().addScaledVector(y, -grip.along.dot(y)).normalize();
    const z = new THREE.Vector3().crossVectors(x, y);
    this.sword.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    // The sword's origin is the middle of the grip; the fist sits towards the pommel.
    // The skeleton is built in centimetres and scaled down, so size the
    // sword for the bone's own units.
    this.model!.updateMatrixWorld(true);
    const boneScale = handJ.bone.getWorldScale(new THREE.Vector3()).x / this.root.getWorldScale(new THREE.Vector3()).x;
    const s = this.sword.scale.x;
    this.sword.scale.setScalar(s / boneScale);
    this.sword.position.copy(grip.centre).addScaledVector(y, (-HAND_AT * s) / boneScale);
    handJ.bone.add(this.sword);

    // Turn the wrist so that, standing, the bar across the palm points
    // forward and down. Rotations in setJoint act before the parents' own
    // motion, so convert the world turn into that frame.
    this.swordWrist.identity();
    this.applyPose(0, 0);
    this.root.updateMatrixWorld(true);
    const rootQ = this.root.getWorldQuaternion(new THREE.Quaternion());
    const handQ = handJ.bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(rootQ.clone().invert());
    const wNow = y.clone().applyQuaternion(handQ).normalize();
    const want = new THREE.Vector3(0.03, -0.5, 1).normalize();
    const delta = new THREE.Quaternion().setFromUnitVectors(wNow, want);
    const restQ = handJ.parentRest.clone().multiply(handJ.rest);
    const P = handQ.clone().multiply(restQ.clone().invert());
    this.swordWrist.copy(P.clone().invert().multiply(delta).multiply(P));
    this.applyPose(0, 0);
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
const WALK_HIP: [number, number][] = [[0, 31], [0.15, 24], [0.5, -15], [0.6, -8], [0.72, 20], [0.88, 33], [1, 31]];
const WALK_KNEE: [number, number][] = [[0, 3], [0.15, 15], [0.4, 4], [0.6, 32], [0.71, 52], [0.86, 20], [1, 3]];
const WALK_ANKLE: [number, number][] = [[0, 0], [0.08, -6], [0.4, 9], [0.6, -16], [0.72, 2], [1, 0]];
// Run: short stance (to about 0.35), then a long swing with the heel tucked high.
const RUN_HIP: [number, number][] = [[0, 26], [0.15, 10], [0.35, -18], [0.45, -14], [0.7, 30], [0.85, 40], [1, 26]];
const RUN_KNEE: [number, number][] = [[0, 24], [0.15, 38], [0.35, 22], [0.5, 70], [0.63, 92], [0.78, 66], [0.9, 36], [1, 24]];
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
 * Curl a glove's fingers round a bar across the palm by bending the mesh in
 * its bind pose (a bend deformer, like closing a strip of card round a pen).
 * Returns the bar in the hand bone's own space: its centre, its axis (pointing
 * to the thumb side, which faces forward in the rest pose) and the direction
 * along the fingers.
 */
function curlHand(mesh: THREE.SkinnedMesh, handName: string, foreName: string, barR: number) {
  const sk = mesh.skeleton;
  const hi = sk.bones.findIndex((b) => b.name === handName);
  const fi = sk.bones.findIndex((b) => b.name === foreName);
  if (hi < 0 || fi < 0) return null;
  const g = mesh.geometry;
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute | undefined;
  const si = g.attributes.skinIndex as THREE.BufferAttribute;
  const sw = g.attributes.skinWeight as THREE.BufferAttribute;
  // Bind-pose joint positions (the mesh's bind matrix is the identity here).
  const handBind = sk.boneInverses[hi].clone().invert();
  const wrist = new THREE.Vector3().setFromMatrixPosition(handBind);
  const elbow = new THREE.Vector3().setFromMatrixPosition(sk.boneInverses[fi].clone().invert());
  const d = wrist.clone().sub(elbow).normalize();

  const idx: number[] = [];
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === hi) w += sw.getComponent(i, k);
    if (w > 0.5) idx.push(i);
  }
  if (idx.length < 20) return null;

  // The hand is flat: its thinnest direction square to d is the palm normal.
  const e1 = Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const a1 = e1.addScaledVector(d, -e1.dot(d)).normalize();
  const a2 = new THREE.Vector3().crossVectors(d, a1);
  let maxU = 0;
  let m1 = 0, m2 = 0;
  for (const i of idx) {
    p.fromBufferAttribute(pos, i).sub(wrist);
    maxU = Math.max(maxU, p.dot(d));
    m1 += p.dot(a1);
    m2 += p.dot(a2);
  }
  m1 /= idx.length;
  m2 /= idx.length;
  let c11 = 0, c12 = 0, c22 = 0;
  for (const i of idx) {
    p.fromBufferAttribute(pos, i).sub(wrist);
    const x = p.dot(a1) - m1;
    const y = p.dot(a2) - m2;
    c11 += x * x;
    c12 += x * y;
    c22 += y * y;
  }
  // Smallest eigenvector of the 2x2 covariance.
  const tr = c11 + c22;
  const det = c11 * c22 - c12 * c12;
  const lmin = tr / 2 - Math.sqrt(Math.max(tr * tr / 4 - det, 0));
  let ex = c12, ey = lmin - c11;
  if (Math.abs(ex) + Math.abs(ey) < 1e-9) { ex = lmin - c22; ey = c12; }
  const n = a1.clone().multiplyScalar(ex).addScaledVector(a2, ey).normalize();
  // The palm faces in towards the body and down in the rest pose.
  const inward = new THREE.Vector3(-Math.sign(wrist.x) || 1, -0.6, 0);
  if (n.dot(inward) < 0) n.negate();
  const w = new THREE.Vector3().crossVectors(d, n).normalize();
  // Blade out of the thumb side, which faces forward (+z) at rest.
  if (w.z < 0) w.negate();

  // Knuckles a little past half the hand's length; bend the fingers beyond.
  const u0 = maxU * 0.5;
  let v0 = 0, wMid = 0, cnt = 0;
  for (const i of idx) {
    p.fromBufferAttribute(pos, i).sub(wrist);
    if (p.dot(d) > u0) {
      v0 += p.dot(n);
      wMid += p.dot(w);
      cnt++;
    }
  }
  if (!cnt) return null;
  v0 /= cnt;
  wMid /= cnt;
  // Fingers wrap a bar a little thicker than the grip (the glove's own thickness).
  const R = barR + 0.014;
  const q = new THREE.Quaternion();
  for (const i of idx) {
    p.fromBufferAttribute(pos, i).sub(wrist);
    const u = p.dot(d);
    if (u <= u0) continue;
    const v = p.dot(n) - v0;
    const ww = p.dot(w);
    const theta = Math.min((u - u0) / R, Math.PI * 1.35);
    const r = R - v;
    const nu = u0 + r * Math.sin(theta);
    const nv = v0 + R - r * Math.cos(theta);
    const out = wrist.clone().addScaledVector(d, nu).addScaledVector(n, nv).addScaledVector(w, ww);
    pos.setXYZ(i, out.x, out.y, out.z);
    if (nor) {
      // Turn the normal the same way: from d towards n by theta.
      q.setFromAxisAngle(new THREE.Vector3().crossVectors(d, n).normalize(), theta);
      p.fromBufferAttribute(nor, i).applyQuaternion(q);
      nor.setXYZ(i, p.x, p.y, p.z);
    }
  }
  pos.needsUpdate = true;
  if (nor) nor.needsUpdate = true;
  g.computeBoundingSphere();

  // The bar, from bind space into the hand bone's space.
  const inv = sk.boneInverses[hi];
  const centre = wrist.clone().addScaledVector(d, u0).addScaledVector(n, v0 + R).addScaledVector(w, wMid).applyMatrix4(inv);
  const rot = new THREE.Matrix3().setFromMatrix4(inv);
  return {
    centre,
    axis: w.clone().applyMatrix3(rot).normalize(),
    along: d.clone().applyMatrix3(rot).normalize(),
  };
}
