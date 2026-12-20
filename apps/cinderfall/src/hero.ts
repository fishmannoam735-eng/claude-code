import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildSword, HAND_AT, GRIP_R, GRIP_LEN, BLADE_LEN } from './sword';
import { sampleAttack, travelAt, type Combat } from './combat';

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

  /** The fight state; while it holds a swing, the arms and body follow it. */
  combat: Combat | null = null;
  private atkSerial = 0;
  /** The attack pose being shown, and the one it is blending from. */
  private atkNow = newAtkPose();
  private atkFrom = newAtkPose();
  private atkSample = { fist: [0, 0, 0], a: 0, yaw: 0, lean: 0 };
  /** Wrist position relative to the sword fist, in the sword's own axes. */
  private wristOff = new THREE.Vector3();
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private v3 = new THREE.Vector3();
  private v4 = new THREE.Vector3();
  private v5 = new THREE.Vector3();
  private v6 = new THREE.Vector3();
  private q1 = new THREE.Quaternion();
  private q2 = new THREE.Quaternion();
  private q3 = new THREE.Quaternion();
  private m1 = new THREE.Matrix4();
  /**
   * Feet during and after a swing, metres ahead of the hips: the stance the
   * swing's steps leave him in. He holds it until he walks off.
   */
  private stance = { Left: 0, Right: 0 };
  private stanceLift = { Left: 0, Right: 0 };
  private stanceW = 0;
  /** Where each foot stood when the current swing began. */
  private stanceAt0 = { Left: 0, Right: 0 };
  /** Each arm's direction and rotation in the bind (A) pose, for turning arms from it. */
  private armBind = new Map<string, THREE.Vector3>();
  /** Maps the right hand's own axes onto the left hand's mirrored ones (from the bind pose). */
  private handMirror = new THREE.Matrix3();
  /** Per arm: the hand's axis that lines up with the elbow hinge in the bind pose (hand's own space). */
  private handHingeLocal = new Map<string, THREE.Vector3>();
  /** Per arm: where the elbow pointed last frame (keeps the choice steady). */
  private prevElbow = new Map<string, THREE.Vector3>();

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

    for (const side of ['Left', 'Right']) {
      if (this.joints.has(`${side}Arm`) && this.joints.has(`${side}ForeArm`)) this.armBind.set(side, this.dirOf(`${side}Arm`, `${side}ForeArm`));
    }
    {
      // Left and right hands are mirror images; record how their own axes
      // relate, to place the left hand as the mirror of the right on the grip.
      const r = this.joints.get('RightHand');
      const l = this.joints.get('LeftHand');
      if (r && l) {
        const mr = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(r.parentRest.clone().multiply(r.rest)));
        const ml = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(l.parentRest.clone().multiply(l.rest)));
        const px = new THREE.Matrix3().set(-1, 0, 0, 0, 1, 0, 0, 0, 1);
        this.handMirror.copy(mr.transpose()).multiply(px).multiply(ml);
      }
    }
    for (const side of ['Left', 'Right']) {
      const u0 = this.armBind.get(side);
      const hj = this.joints.get(`${side}Hand`);
      if (!u0 || !hj) continue;
      const h0 = new THREE.Vector3().crossVectors(u0, new THREE.Vector3(0, 0, 1)).normalize();
      const qb = hj.parentRest.clone().multiply(hj.rest);
      this.handHingeLocal.set(side, h0.applyQuaternion(qb.invert()));
    }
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
  private lastDt = 1 / 60;
  private applyPose(speed: number, dt: number) {
    if (dt > 0) this.lastDt = dt;
    this.updateAttackPose();
    // Walking off ends the held stance (quickly, so the walk takes over).
    if (!this.combat?.attack && speed > 0.25 && dt > 0) this.stanceW = Math.max(0, this.stanceW - dt * 5);
    const atk = this.atkNow;
    const aw = atk.w;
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
      // Swinging, the knees bend and the hips sink into the strike.
      hh = this.hipH - aw * atk.drop;
    }

    // Running, the whole body leans forward from the hips, not just the chest.
    const hipLean = moving * run * 10 * D;
    for (const f of feet) {
      // Feet fall close to one line under the body when walking, as people do.
      const inward = (2.5 + moving * 3.5) * D * (f.side === 'Left' ? -1 : 1);
      const leg = legs?.[f.side];
      if (!leg) continue;
      // Two-bone IK in the side view: hip -> knee -> ankle point.
      const py = -(hh - lerp(f.fy, this.stanceLift[f.side], aw));
      // After a swing he keeps his stance until he walks off; during one,
      // the feet stand and step where the swing puts them.
      const held = lerp(f.fx, this.stance[f.side], this.stanceW);
      const fx = lerp(held, this.stance[f.side], aw);
      const pz = fx + leg.zOff;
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
      const flat = lerp(f.pitch, 0, Math.max(aw, this.stanceW)) - hipRot - kneeRot;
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
    // Collarbones rest unless a swing lifts them (set again below).
    this.setJoint('RightShoulder', null);
    this.setJoint('LeftShoulder', null);
    // The left hand rests too (a two-handed swing turns it).
    this.setJoint('LeftHand', null);
    // A swing turns the shoulders into the cut and leans the body behind it.
    const ay = aw * atk.yaw * D;
    const al = aw * atk.lean * D;
    this.setJoint('Hips', this.qx(hipLean + al * 0.25, turn + ay * 0.25, tilt));
    this.setJoint('Spine', this.qx(lean * 0.5 + al * 0.35 + breathe * 0.015, -turn * 0.6 + ay * 0.3, -tilt * 0.6));
    this.setJoint('Spine01', this.qx(lean * 0.3 + al * 0.25 + breathe * 0.01, -turn * 0.5 + ay * 0.25, -tilt * 0.4));
    this.setJoint('Spine02', this.qx(lean * 0.2 + al * 0.15, -turn * 0.4 + ay * 0.2, 0));
    // The head stays up, eyes ahead, whatever the lean.
    this.setJoint('neck', this.qx(-(lean + hipLean + al) * 0.5, turn * 0.3 - ay * 0.5, 0));
    this.setJoint('Head', this.qx(-(lean + hipLean + al) * 0.35 + Math.sin(this.time * 0.4) * 0.02 * (1 - moving), turn * 0.2, 0));

    // The legs were solved for a hip at height hh above the ground.
    if (this.model && this.legs) this.model.position.y = this.hipH - aw * atk.drop - this.legs.rest + breathe * 0.004;

    if (aw > 0.001 || atk.two > 0.001) this.applyAttackArms();
  }

  // ------------------------------------------------------------ attacks

  /** Work out this frame's attack pose, blending in, out and between swings. */
  private updateAttackPose() {
    const c = this.combat;
    const now = this.atkNow;
    const a = c?.attack;
    if (!c || !a) {
      now.w = 0;
      now.two = 0;
      this.prevElbow.clear();
      return;
    }
    if (c.serial !== this.atkSerial) {
      // A new swing: blend from wherever the last one had got to.
      this.atkSerial = c.serial;
      copyAtkPose(now, this.atkFrom);
      // Feet start where they stand now.
      this.stanceAt0.Left = this.stance.Left * this.stanceW;
      this.stanceAt0.Right = this.stance.Right * this.stanceW;
    }
    // Feet: planted on the ground while the body moves forward, except
    // during the swing's steps, when a foot lifts and moves to its new place.
    const travel = travelAt(a, c.t);
    for (const side of ['Left', 'Right'] as const) {
      let pos = this.stanceAt0[side];
      let lift = 0;
      for (const st of a.steps) {
        if (st.foot !== side || c.t < st.t0) continue;
        const target = travelAt(a, st.t1) + st.to;
        if (c.t >= st.t1) pos = target;
        else {
          const u = smooth01((c.t - st.t0) / (st.t1 - st.t0));
          pos = lerp(pos, target, u);
          lift = st.lift * Math.sin(Math.PI * u);
        }
      }
      this.stance[side] = pos - travel;
      this.stanceLift[side] = lift;
    }
    this.stanceW = 1;
    const s = sampleAttack(a, c.t, this.atkSample);
    const last = a.keys[a.keys.length - 1].t;
    const kIn = smooth01(c.t / (a.keys[0].t * 0.9));
    const kOut = 1 - smooth01((c.t - last) / (a.dur - last));
    // The swing plane gives the blade direction; the edge leads the motion.
    const r = s.a * (Math.PI / 180);
    const B = this.v1.set(...a.ahead).multiplyScalar(Math.cos(r)).addScaledVector(this.v2.set(...a.side), Math.sin(r)).normalize();
    const X = this.v3
      .set(...a.ahead)
      .multiplyScalar(Math.sin(r))
      .addScaledVector(this.v2.set(...a.side), -Math.cos(r))
      .multiplyScalar(a.edge);
    X.addScaledVector(B, -X.dot(B)).normalize();
    const Z = this.v4.crossVectors(X, B);
    const Q = this.q1.setFromRotationMatrix(this.m1.makeBasis(X, B, Z));
    const F = this.v5.set(s.fist[0], s.fist[1], s.fist[2]);
    // Hips sink as the body leans into the strike.
    const drop = a.drop * Math.min(1, Math.max(0, s.lean / 15));
    const from = this.atkFrom;
    if (from.w > 0.001) {
      now.fist.lerpVectors(from.fist, F, kIn);
      now.frame.slerpQuaternions(from.frame, Q, kIn);
      now.yaw = lerp(from.yaw, s.yaw, kIn);
      now.lean = lerp(from.lean, s.lean, kIn);
      now.drop = lerp(from.drop, drop, kIn);
      now.w = lerp(from.w, 1, kIn) * kOut;
      now.two = lerp(from.two, a.twoHand ? 1 : 0, kIn) * kOut;
    } else {
      now.fist.copy(F);
      now.frame.copy(Q);
      now.yaw = s.yaw;
      now.lean = s.lean;
      now.drop = drop;
      now.w = kIn * kOut;
      now.two = a.twoHand ? now.w : 0;
    }
  }

  /** Position in character space. */
  private cPos(o: THREE.Object3D, out: THREE.Vector3) {
    return this.root.worldToLocal(o.getWorldPosition(out));
  }
  /** Rotation in character space. */
  private cQuat(o: THREE.Object3D, out: THREE.Quaternion) {
    this.root.getWorldQuaternion(this.q3).invert();
    return o.getWorldQuaternion(out).premultiply(this.q3);
  }
  /** Turn a bone so that a character-space rotation `delta` is added on top of its current pose. */
  private turnBone(bone: THREE.Object3D, delta: THREE.Quaternion) {
    const pq = this.cQuat(bone.parent!, this.q2);
    // local' = parent⁻¹ · delta · parent · local
    bone.quaternion.premultiply(this.q3.copy(pq).invert().multiply(delta).multiply(pq).normalize());
    // (q3 is free again: cQuat used it only as scratch.)
    bone.updateMatrixWorld(true);
  }
  private aimBone(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
    const d = new THREE.Quaternion().setFromUnitVectors(from.normalize(), to.normalize());
    this.turnBone(bone, d);
  }

  /**
   * Point the upper arm along `want` (character space), turning it from its
   * A-pose (the pose the mesh was made in) by the shortest way. Turning it
   * from the hanging pose instead can twist the shoulder half a turn when
   * the arm goes overhead, which tears the shoulder armour out of place.
   */
  private aimUpperArm(side: string, bone: THREE.Object3D, want: THREE.Vector3, hinge: THREE.Vector3) {
    const j = this.joints.get(`${side}Arm`)!;
    const bind = this.armBind.get(side);
    if (!bind) {
      this.aimBone(bone, this.cPos(this.joints.get(`${side}ForeArm`)!.bone, new THREE.Vector3()).sub(this.cPos(bone, new THREE.Vector3())), want);
      return;
    }
    // The chest's own turn since the bind pose.
    const parentQ = this.cQuat(bone.parent!, new THREE.Quaternion());
    const chestDelta = parentQ.clone().multiply(j.parentRestInv);
    const inv = chestDelta.clone().invert();
    const local = want.clone().normalize().applyQuaternion(inv);
    const R = new THREE.Quaternion().setFromUnitVectors(bind, local);
    // Roll the arm about its length so the elbow's hinge lies across the
    // plane the arm bends in: the elbow then bends like a hinge, never twisted.
    const h0 = new THREE.Vector3().crossVectors(bind, new THREE.Vector3(0, 0, 1)).normalize().applyQuaternion(R);
    const h = hinge.clone().applyQuaternion(inv);
    h.addScaledVector(local, -h.dot(local)).normalize();
    h0.addScaledVector(local, -h0.dot(local)).normalize();
    const roll = Math.atan2(new THREE.Vector3().crossVectors(h0, h).dot(local), h0.dot(h));
    R.premultiply(new THREE.Quaternion().setFromAxisAngle(local, roll));
    this.toParent(j, R, this.tmpQ);
    bone.quaternion.copy(this.tmpQ).multiply(j.rest);
    bone.updateMatrixWorld(true);
  }

  /**
   * Two-bone arm IK: put the wrist at W with the elbow bending towards
   * `pole`, then (sword hand) turn the hand so the sword lies along `frame`.
   */
  private reachArm(side: 'Left' | 'Right', W: THREE.Vector3, pole: THREE.Vector3, handQ?: THREE.Quaternion) {
    const arm = this.joints.get(`${side}Arm`)?.bone;
    const fore = this.joints.get(`${side}ForeArm`)?.bone;
    const hand = this.joints.get(`${side}Hand`)?.bone;
    if (!arm || !fore || !hand) return;
    const S = this.cPos(arm, new THREE.Vector3());
    const E0 = this.cPos(fore, new THREE.Vector3());
    const H0 = this.cPos(hand, new THREE.Vector3());
    const a = E0.distanceTo(S);
    const b = H0.distanceTo(E0);
    const dv = W.clone().sub(S);
    const d = Math.min(Math.max(dv.length(), Math.abs(a - b) + 0.01), a + b - 0.004);
    const n = dv.normalize();
    const cosA = (a * a + d * d - b * b) / (2 * a * d);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    let p = pole.clone().addScaledVector(n, -pole.dot(n)).normalize();
    if (handQ) p = this.chooseElbow(side, arm, S, n, a, b, cosA, sinA, d, p, handQ);
    const E = S.clone().addScaledVector(n, a * cosA).addScaledVector(p, a * sinA);
    const Wc = S.clone().addScaledVector(n, d);
    const dirU = E.clone().sub(S).normalize();
    const dirF = Wc.clone().sub(E).normalize();
    const hinge = new THREE.Vector3().crossVectors(dirU, dirF);
    // Arm almost straight: take the bend plane from the pole instead.
    if (hinge.lengthSq() < 0.01) hinge.crossVectors(p, dirU);
    hinge.normalize();
    this.aimUpperArm(side, arm, E.clone().sub(S), hinge);
    // Forearm: from its own rest angle to the upper arm, bend about the
    // hinge only (no twist yet: turning the hand over comes after).
    const fj = this.joints.get(`${side}ForeArm`)!;
    fore.quaternion.copy(fj.rest);
    fore.updateMatrixWorld(true);
    const E1 = this.cPos(fore, new THREE.Vector3());
    const H1 = this.cPos(hand, new THREE.Vector3());
    this.aimBone(fore, H1.sub(E1), Wc.sub(E1));
  }

  /**
   * Where should the elbow go? Any point on a circle round the shoulder-wrist
   * line reaches the wrist; pick the one that lets the hand hold the sword
   * with the least turning of the forearm and of the upper arm, close to the
   * natural elbow direction and to last frame's choice.
   */
  private chooseElbow(
    side: string,
    arm: THREE.Object3D,
    S: THREE.Vector3,
    n: THREE.Vector3,
    a: number,
    b: number,
    cosA: number,
    sinA: number,
    d: number,
    pref: THREE.Vector3,
    handQ: THREE.Quaternion,
  ): THREE.Vector3 {
    const kLocal = this.handHingeLocal.get(side);
    const u0 = this.armBind.get(side);
    const j = this.joints.get(`${side}Arm`);
    if (!kLocal || !u0 || !j) return pref;
    const chestInv = this.cQuat(arm.parent!, new THREE.Quaternion()).multiply(j.parentRestInv).invert();
    const k = kLocal.clone().applyQuaternion(handQ);
    const c1 = pref;
    const c2 = new THREE.Vector3().crossVectors(n, c1);
    const prev = this.prevElbow.get(side);
    const W = S.clone().addScaledVector(n, d);
    const zf = new THREE.Vector3(0, 0, 1);
    const ang = (u: THREE.Vector3, v: THREE.Vector3, axis: THREE.Vector3) => {
      const uu = u.clone().addScaledVector(axis, -u.dot(axis));
      const vv = v.clone().addScaledVector(axis, -v.dot(axis));
      return Math.atan2(new THREE.Vector3().crossVectors(uu, vv).dot(axis), uu.dot(vv));
    };
    let best = pref;
    let bestCost = Infinity;
    // First frame: search the whole circle. After that the elbow may only
    // move a little each frame, so it glides to a better place, never jumps.
    let thetas: number[];
    if (prev) {
      const pp = prev.clone().addScaledVector(n, -prev.dot(n)).normalize();
      const th0 = Math.atan2(pp.dot(c2), pp.dot(c1));
      const step = Math.min(0.7, 0.21 * this.lastDt * 60);
      thetas = Array.from({ length: 11 }, (_, i) => th0 + step * (i / 5 - 1));
    } else thetas = Array.from({ length: 36 }, (_, i) => (i / 36) * Math.PI * 2);
    for (const th of thetas) {
      const pd = c1.clone().multiplyScalar(Math.cos(th)).addScaledVector(c2, Math.sin(th));
      const E = S.clone().addScaledVector(n, a * cosA).addScaledVector(pd, a * sinA);
      const dirU = E.clone().sub(S).normalize();
      const dirF = W.clone().sub(E).normalize();
      const h = new THREE.Vector3().crossVectors(dirU, dirF);
      if (h.lengthSq() < 1e-4) h.crossVectors(pd, dirU);
      h.normalize();
      // Forearm turn needed to bring the hand's hinge axis round to the elbow's.
      const pron = ang(h, k, dirF);
      // Upper-arm roll needed (from its A-pose, by the shortest way).
      const loc = dirU.clone().applyQuaternion(chestInv);
      const R1 = new THREE.Quaternion().setFromUnitVectors(u0, loc);
      const h0 = new THREE.Vector3().crossVectors(u0, zf).normalize().applyQuaternion(R1);
      const roll = ang(h0, h.clone().applyQuaternion(chestInv), loc);
      const dev = Math.acos(Math.max(-1, Math.min(1, pd.dot(pref))));
      const tmp = prev ? Math.acos(Math.max(-1, Math.min(1, pd.dot(prev)))) : 0;
      const cost = pron * pron + 0.8 * roll * roll + 0.5 * dev * dev + 2 * tmp * tmp;
      if (cost < bestCost) {
        bestCost = cost;
        best = pd;
      }
    }
    this.prevElbow.set(side, best.clone());
    return best;
  }

  private applyAttackArms() {
    const atk = this.atkNow;
    const w = atk.w;
    this.root.updateMatrixWorld(true);
    const hand = this.joints.get('RightHand')?.bone;
    if (!hand) return;
    // Where the locomotion pose put the fist and the sword.
    const swordQ = this.cQuat(this.sword, new THREE.Quaternion());
    const fistNow = this.cPos(this.fistMark, new THREE.Vector3());
    const wristNow = this.cPos(hand, new THREE.Vector3());
    // Blend towards the attack's fist and sword frame by the weight.
    const F = fistNow.clone().lerp(atk.fist, w);
    const Q = swordQ.clone().slerp(atk.frame, w);
    const W = this.wristOff.clone().applyQuaternion(Q).add(F);
    // Elbow: down and out normally; out to the side as the hand rises overhead.
    const high = Math.min(1, Math.max(0, (F.y - 1.3) / 0.35));
    // Arms raised: the collarbones lift with them, as real shoulders do.
    const lift = w * high * 16 * (Math.PI / 180);
    // The shoulder goes with the arm: forward as the cut reaches out in
    // front, back as the sword is drawn behind.
    const reach = Math.min(1, Math.max(-1, (F.z - 0.12) / 0.36));
    const protract = w * (reach > 0 ? reach * 20 : reach * 12) * (Math.PI / 180);
    this.setJoint('RightShoulder', this.qx(0, protract, -lift));
    if (atk.two > 0.001) this.setJoint('LeftShoulder', this.qx(0, 0, lift * atk.two));
    this.root.updateMatrixWorld(true);
    // Elbow: down and a little out; as the hands go up, out and forward
    // (never pulled back behind the body).
    const pole = new THREE.Vector3(-0.6 - high * 0.3, -1 + high * 1.0, -0.3 + high * 0.8).normalize();
    const elbow = this.cPos(this.joints.get('RightForeArm')!.bone, new THREE.Vector3());
    const shoulder = this.cPos(this.joints.get('RightArm')!.bone, new THREE.Vector3());
    const curPole = elbow.sub(shoulder.add(wristNow).multiplyScalar(0.5));
    pole.lerp(curPole.normalize(), 1 - w);
    const swordInHand = this.sword.quaternion.clone().invert();
    this.reachArm('Right', W, pole, Q.clone().multiply(swordInHand));
    // Turn the hand so the sword lies along the wanted frame.
    const cur = this.cQuat(this.sword, new THREE.Quaternion());
    this.turnBone(hand, Q.clone().multiply(cur.invert()));

    this.spreadTwist('Right');

    // Two-handed: the left hand closes on the grip just above the right, as
    // its mirror image (reflected across the plane of the blade and edge).
    if (atk.two > 0.001) {
      const two = atk.two;
      const S = this.cQuat(this.sword, new THREE.Quaternion());
      const Y = new THREE.Vector3(0, 1, 0).applyQuaternion(S);
      const Zs = new THREE.Vector3(0, 0, 1).applyQuaternion(S);
      // Reflection across the plane holding the blade and the edge.
      const refl = new THREE.Matrix3().set(
        1 - 2 * Zs.x * Zs.x, -2 * Zs.x * Zs.y, -2 * Zs.x * Zs.z,
        -2 * Zs.y * Zs.x, 1 - 2 * Zs.y * Zs.y, -2 * Zs.y * Zs.z,
        -2 * Zs.z * Zs.x, -2 * Zs.z * Zs.y, 1 - 2 * Zs.z * Zs.z,
      );
      const fistR = this.cPos(this.fistMark, new THREE.Vector3());
      const wristR = this.cPos(hand, new THREE.Vector3());
      const fistL = fistR.clone().addScaledVector(Y, 0.115);
      const wantW = wristR.sub(fistR).applyMatrix3(refl).add(fistL);
      const mr = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(this.cQuat(hand, new THREE.Quaternion())));
      const ml = refl.clone().multiply(mr).multiply(this.handMirror);
      const e = ml.elements;
      const wantQ = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().set(e[0], e[3], e[6], 0, e[1], e[4], e[7], 0, e[2], e[5], e[8], 0, 0, 0, 0, 1),
      );
      const lHand = this.joints.get('LeftHand')!.bone;
      const lw = this.cPos(lHand, new THREE.Vector3()).lerp(wantW, two);
      const lh = Math.min(1, Math.max(0, (lw.y - 1.3) / 0.35));
      this.setJoint('LeftShoulder', this.qx(0, -protract * two, lift * two));
      lHand.parent?.parent?.parent?.updateMatrixWorld(true);
      const curL0 = this.cQuat(lHand, new THREE.Quaternion());
      this.reachArm('Left', lw, new THREE.Vector3(0.6 + lh * 0.3, -1 + lh * 1.0, -0.3 + lh * 0.8).normalize(), curL0.slerp(wantQ, two));
      const curL = this.cQuat(lHand, new THREE.Quaternion());
      const toQ = curL.clone().slerp(wantQ, two);
      this.turnBone(lHand, toQ.multiply(curL.invert()));
      this.spreadTwist('Left');
    }
  }

  /**
   * A wrist cannot twist far; turning the hand over is done by the forearm.
   * Move any twist of the hand beyond ±30° (about the forearm's length)
   * into the forearm, leaving the hand pointing exactly as it was.
   */
  private spreadTwist(side: 'Left' | 'Right') {
    const fj = this.joints.get(`${side}ForeArm`);
    const hj = this.joints.get(`${side}Hand`);
    if (!fj || !hj) return;
    const E = this.cPos(fj.bone, new THREE.Vector3());
    const axis = this.cPos(hj.bone, new THREE.Vector3()).sub(E).normalize();
    const Qf = this.cQuat(fj.bone, new THREE.Quaternion());
    const Qh = this.cQuat(hj.bone, new THREE.Quaternion());
    const D = Qh.multiply(Qf.multiply(hj.rest).invert());
    let phi = 2 * Math.atan2(D.x * axis.x + D.y * axis.y + D.z * axis.z, D.w);
    phi = Math.atan2(Math.sin(phi), Math.cos(phi));
    const keep = Math.max(-0.44, Math.min(0.44, phi));
    const excess = phi - keep;
    if (Math.abs(excess) < 1e-3) return;
    const rot = new THREE.Quaternion().setFromAxisAngle(axis, excess);
    this.turnBone(fj.bone, rot);
    this.turnBone(hj.bone, rot.invert());
  }

  /** A marker inside the sword fist, carried by the sword. */
  private fistMark = new THREE.Object3D();

  /** The cutting part of the blade, in world space: from near the guard to the tip. */
  bladeSegment(a: THREE.Vector3, b: THREE.Vector3) {
    this.sword.updateMatrixWorld(true);
    this.sword.localToWorld(a.set(0, GRIP_LEN / 2 + 0.06, 0));
    this.sword.localToWorld(b.set(0, GRIP_LEN / 2 + 0.018 + BLADE_LEN, 0));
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

    // For attacks: where the fist sits on the grip, and where the wrist is
    // relative to it in the sword's own axes.
    this.fistMark.position.set(0, HAND_AT, 0);
    this.sword.add(this.fistMark);
    this.root.updateMatrixWorld(true);
    const fist = this.cPos(this.fistMark, new THREE.Vector3());
    const wrist = this.cPos(handJ.bone, new THREE.Vector3());
    const sq = this.cQuat(this.sword, new THREE.Quaternion());
    this.wristOff.copy(wrist.sub(fist)).applyQuaternion(sq.invert());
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
  // A phone on a weak connection can drop a 3 MB download part way: try again
  // a few times before giving up.
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await fetchAsGlbOnce(url, onProgress, attempt > 0);
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  throw last;
}

async function fetchAsGlbOnce(url: string, onProgress: ((f: number) => void) | undefined, fresh: boolean): Promise<ArrayBuffer> {
  // On a retry, skip any half-stored copy in the cache.
  const res = await fetch(url, fresh ? { cache: 'reload' } : undefined);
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
  if (res.headers.get('content-length') && text.length < total * 0.98) throw new Error(`Hero model: download cut short (${text.length} of ${total} bytes)`);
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

interface AtkPose {
  w: number;
  /** How much the left hand joins the grip. */
  two: number;
  fist: THREE.Vector3;
  frame: THREE.Quaternion;
  yaw: number;
  lean: number;
  drop: number;
}
function newAtkPose(): AtkPose {
  return { w: 0, two: 0, fist: new THREE.Vector3(), frame: new THREE.Quaternion(), yaw: 0, lean: 0, drop: 0 };
}
function copyAtkPose(a: AtkPose, b: AtkPose) {
  b.w = a.w;
  b.two = a.two;
  b.fist.copy(a.fist);
  b.frame.copy(a.frame);
  b.yaw = a.yaw;
  b.lean = a.lean;
  b.drop = a.drop;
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
