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
  private animSpeed = 0;
  private hipH = 0;
  /** Leg bone lengths and rest directions (side view), measured once. */
  private legs: Record<'Left' | 'Right', LegGeom> & { rest: number } | null = null;
  private swordWrist = new THREE.Quaternion();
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
    this.measureLegs();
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
   * Record the legs as they stand (base pose only): thigh from hip to knee,
   * and the shin from the knee straight down to ankle height. (This rig's
   * foot bone sits behind the heel, so the point under the knee is the one
   * that should land on the ground.)
   */
  private measureLegs() {
    for (const n of ['LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot']) this.setJoint(n, null);
    this.model?.position.set(0, 0, 0);
    this.root.updateMatrixWorld(true);
    const at = (n: string) => {
      const b = this.joints.get(n)?.bone;
      if (!b) return null;
      return this.root.worldToLocal(b.getWorldPosition(new THREE.Vector3()));
    };
    const out: Partial<Record<'Left' | 'Right', LegGeom>> = {};
    let rest = 0;
    for (const side of ['Left', 'Right'] as const) {
      const hip = at(`${side}UpLeg`);
      const knee = at(`${side}Leg`);
      const foot = at(`${side}Foot`);
      if (!hip || !knee || !foot) return;
      const T: [number, number] = [knee.y - hip.y, knee.z - hip.z];
      // The foot mesh hangs on the foot bone, so that is the point to plant.
      const S: [number, number] = [foot.y - knee.y, foot.z - knee.z];
      const dRest = Math.hypot(foot.y - hip.y, foot.z - hip.z);
      out[side] = { a: Math.hypot(T[0], T[1]), b: Math.hypot(S[0], S[1]), T, S, aT: Math.atan2(T[1], T[0]), aS: Math.atan2(S[1], S[0]), dRest, zOff: foot.z - hip.z };
      rest = hip.y - foot.y;
    }
    this.legs = { Left: out.Left!, Right: out.Right!, rest };
    this.hipH = rest;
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
    // Stride length grows with speed; the stride rate follows from it, so the
    // foot on the ground moves back exactly as fast as the body moves forward:
    // it stays planted, no sliding, no shuffling.
    const stride = lerp(0.75 + speed * 0.38, 1.3 + speed * 0.44, run);
    const cadence = speed / stride;
    if (moving > 0.02) this.phase = (this.phase + dt * cadence) % 1;
    this.time += dt;
    const breathe = Math.sin(this.time * 1.6) * (1 - moving);
    const D = Math.PI / 180;
    const S = stride * moving;
    // Part of the stride each foot spends on the ground.
    const beta = lerp(0.6, 0.36, run);
    // How high the foot lifts in the swing: a running knee comes up high.
    const lift = moving * lerp(0.085, 0.4, run);

    // Foot targets for both legs, relative to the ground under the hip.
    const feet: { side: 'Left' | 'Right'; t: number; fx: number; fy: number; pitch: number; stance: boolean; free: number }[] = [];
    for (const [side, off] of [
      ['Left', 0],
      ['Right', 0.5],
    ] as const) {
      const t = (this.phase + off) % 1;
      let fx: number, fy: number, pitch: number;
      const stance = t < beta;
      if (stance) {
        // Planted: slides back under the body at walking speed.
        fx = (S * beta) / 2 - S * t;
        fy = 0;
        // Heel peels up just before the foot leaves the ground.
        pitch = smooth01((t - (beta - 0.14)) / 0.14) * lerp(0.3, 0.45, run) * moving;
      } else {
        const u = (t - beta) / (1 - beta);
        // Hermite curve: leaves and lands at the same speed the planted
        // foot moves, so there is no jolt at lift-off or touch-down.
        const p0 = (-S * beta) / 2;
        const p1 = (S * beta) / 2;
        // Leaves the ground still drifting back a little, lands moving back a little.
        const m = -S * (1 - beta) * 0.45;
        const u2 = u * u;
        const u3 = u2 * u;
        fx = (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * m + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * m;
        // Knee drive when running: the foot reaches a little further mid-swing.
        fx += run * moving * 0.25 * Math.sin(Math.PI * u) ** 2;
        // Lift: rises smoothly from the toe-off, highest a little before
        // mid-swing (heel up behind), then settles onto the ground.
        fy = lift * 10.9 * Math.pow(u, 1.5) * (1 - u) * (1 - u);
        pitch = lerp(lerp(0.3, 0.45, run) * moving, -0.08 * moving, smooth01(u / 0.8));
      }
      // A heel peeling up pivots the foot on the ball of the foot, not the
      // ankle: lift the ankle so the toes stay on the ground, never through it.
      fy += 0.12 * Math.sin(Math.max(0, pitch));
      // Off the ground, the foot follows the shin (ankle at its natural right
      // angle) rather than staying level with the ground, which bent the ankle
      // like a broken one when the leg swung back. It levels out again just
      // before landing.
      const free = stance ? 0 : smooth01(((t - beta) / (1 - beta)) / 0.2) * (1 - smooth01(((t - beta) / (1 - beta) - 0.6) / 0.3));
      feet.push({ side, t, fx, fy, pitch, stance, free });
    }

    // Hip height: walking, as high as the standing legs allow (it rises over
    // each step and dips as the next foot lands); running, a steady bounce.
    const legs = this.legs;
    let hh = 0;
    if (legs) {
      // Walking: highest as each leg passes under the body (mid-stance),
      // lowest as the weight changes feet. A smooth curve, so no jolts.
      const midStance = beta / 2;
      const walkH = legs.rest * 0.97 + Math.cos((this.phase - midStance) * Math.PI * 4) * legs.rest * 0.02;
      const step = (this.phase * 2 + 1) % 1;
      const runH = legs.rest * 0.93 - Math.cos((step - 0.15) * Math.PI * 2) * 0.03;
      const want = lerp(walkH, runH, run * moving);
      this.hipH = dt > 0 ? this.hipH + (want - this.hipH) * (1 - Math.exp(-dt * 20)) : want;
      hh = this.hipH;
    }

    // Running, the whole body leans forward from the hips, not just the chest.
    const hipLean = moving * run * 10 * D;
    for (const f of feet) {
      // Feet fall close to one line under the body when walking, as people do.
      const inward = (2.5 + moving * 3.5) * D * (f.side === 'Left' ? -1 : 1);
      const leg = legs?.[f.side];
      if (!leg) continue;
      // Two-bone IK in the side view: hip -> knee -> ankle point.
      const py = -(hh - f.fy);
      const pz = f.fx + leg.zOff;
      // Soft limit: as the target goes out of reach the leg eases straight,
      // rather than snapping straight (which jolts).
      const raw = Math.hypot(py, pz);
      const k = 0.02;
      const d = Math.max(leg.dRest - k * Math.log(1 + Math.exp((leg.dRest - raw) / k)) - 0.004, Math.abs(leg.a - leg.b) + 0.05);
      const c = (d * d - leg.a * leg.a - leg.b * leg.b) / 2;
      const r = Math.acos(Math.min(1, Math.max(-1, c / (leg.a * leg.b))));
      const kneeRot = leg.aT + r - leg.aS;
      const qy = leg.T[0] + (leg.S[0] * Math.cos(kneeRot) - leg.S[1] * Math.sin(kneeRot));
      const qz = leg.T[1] + (leg.S[0] * Math.sin(kneeRot) + leg.S[1] * Math.cos(kneeRot));
      const hipRot = Math.atan2(pz, py) - Math.atan2(qz, qy);
      // The pelvis is pitched forward by hipLean; the thigh angle is solved
      // relative to the ground, so take that pitch back out.
      this.setJoint(`${f.side}UpLeg`, this.qx(hipRot - hipLean, 0, inward));
      this.setJoint(`${f.side}Leg`, this.qx(kneeRot));
      // On the ground: sole level, plus the heel lift. In the air: the foot
      // keeps its natural angle to the shin, toes pointing a touch down.
      const flat = f.pitch - hipRot - kneeRot;
      this.setJoint(`${f.side}Foot`, this.qx(lerp(flat, 0.12 * moving, f.free)));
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
    const lean = moving * lerp(3, 14, run) * D;
    const turn = Math.sin(lt * Math.PI * 2) * moving * lerp(3, 6, run) * D;
    // No side-to-side roll: with the heavy armour it reads as a waddle.
    const tilt = 0;
    this.setJoint('Hips', this.qx(hipLean, turn, tilt));
    this.setJoint('Spine', this.qx(lean * 0.5 + breathe * 0.015, -turn * 0.6, -tilt * 0.6));
    this.setJoint('Spine01', this.qx(lean * 0.3 + breathe * 0.01, -turn * 0.5, -tilt * 0.4));
    this.setJoint('Spine02', this.qx(lean * 0.2, -turn * 0.4, 0));
    // The head stays up, eyes ahead, whatever the lean.
    this.setJoint('neck', this.qx(-(lean + hipLean) * 0.5, turn * 0.3, 0));
    this.setJoint('Head', this.qx(-(lean + hipLean) * 0.35 + Math.sin(this.time * 0.4) * 0.02 * (1 - moving), turn * 0.2, 0));

    // The legs were solved for a hip at height hh above the ground.
    if (this.model && this.legs) this.model.position.y = this.hipH - this.legs.rest + breathe * 0.004;
  }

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

interface LegGeom {
  /** Thigh and shin lengths. */
  a: number;
  b: number;
  /** Thigh and shin vectors at rest, as (y, z), and their angles. */
  T: [number, number];
  S: [number, number];
  aT: number;
  aS: number;
  /** Hip-to-foot distance standing (the leg is never straightened past it), and the foot's offset behind the hip. */
  dRest: number;
  zOff: number;
}
