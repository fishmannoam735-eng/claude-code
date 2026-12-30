import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildSword, HAND_AT, GUARD_UNDER, GRIP_R, GRIP_LEN, BLADE_LEN } from './sword';
import { type Sample, sampleAttack, travelAt, type Combat, type AttackDef } from './combat';
import { Mocap, type MocapFile, type Clip, GAIT } from './clips';

// The hero: the 3D model made from your A-pose picture. Idle, walk and run
// are motion-captured clips (Mixamo, see clips.ts). With the sword drawn he
// stands and walks the same, but the sword arm carries the blade forward and
// down in a firm one-handed grip (code, below), and he runs with Mixamo's
// greatsword run; the swings are animated in code and blend in over them. The
// code walk below is kept as a fallback if the clips fail to load, and it
// still gives the legs their stance during a swing. Rotations are given in the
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

/** How far the grip runs diagonally across the palm (radians). */
const GRIP_DIAG = (20 * Math.PI) / 180;

const _rollQ = new THREE.Quaternion();
const _tuckQ = new THREE.Quaternion();
const _tuckI = new THREE.Quaternion();
const _tuckP = new THREE.Quaternion();
const _tuckH = new THREE.Vector3();
const _tuckT = new THREE.Vector3();
const _tuckC = new THREE.Vector3();
const _rollAxis = new THREE.Vector3();

/** Drinking (seconds): the flask leaves the belt, reaches his lips, comes away, is back on the belt; and the whole. */
export const DRINK = { take: 0.28, sip: 0.72, done: 1.3, stow: 1.64, dur: 1.88 };
/** His mouth from the head joint (character space, standing straight, metres). */
const MOUTH: [number, number, number] = [0, 0.015, 0.125];
/** From the middle of the flask to its lip (metres). */
const FLASK_NECK = 0.12;
/** Where the flask hangs, from the hips (character space, metres). */
const BELT: [number, number, number] = [0.2, 0.09, 0.2];
const _up = new THREE.Vector3(0, 1, 0);

/** The ember flask: a small dark bottle with fire-coloured glass, its middle at the origin, neck up. */
function buildFlask() {
  const g = new THREE.Group();
  const turned = (pts: number[][], m: THREE.MeshStandardMaterialParameters) =>
    new THREE.Mesh(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 16), new THREE.MeshStandardMaterial(m));
  // The glass, lit from within low down where the ember lies; an iron cage, a leather-bound neck and an iron lip.
  const glass = turned(
    [[0, -0.078], [0.03, -0.077], [0.041, -0.066], [0.045, -0.045], [0.044, -0.015], [0.036, 0.015], [0.022, 0.036], [0.015, 0.05]],
    { color: 0x3c170a, emissive: 0xff5a10, emissiveIntensity: 0.09, roughness: 0.12, metalness: 0.05 },
  );
  const iron = { color: 0x3a332d, roughness: 0.55, metalness: 0.7 };
  const neck = turned([[0.0165, 0.036], [0.0175, 0.045], [0.0155, 0.07], [0.0165, 0.092]], { color: 0x35241a, roughness: 0.9 });
  const lip = turned([[0.0165, 0.092], [0.021, 0.095], [0.021, 0.106], [0.018, 0.118], [0.012, 0.118], [0.01, 0.09]], iron);
  g.add(glass, neck, lip, turned([[0.0445, -0.058], [0.0475, -0.056], [0.0475, -0.046], [0.0455, -0.044]], iron), turned([[0.0405, 0.0], [0.043, 0.002], [0.04, 0.012], [0.0375, 0.012]], iron));
  for (let k = 0; k < 4; k++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.062, 0.004), new THREE.MeshStandardMaterial(iron));
    rib.position.set(Math.sin((k * Math.PI) / 2) * 0.0455, -0.024, Math.cos((k * Math.PI) / 2) * 0.0455);
    rib.rotation.y = (k * Math.PI) / 2;
    g.add(rib);
  }
  g.visible = false;
  return g;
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
  /** How far the carry would bend the wrist sideways (degrees; at most 30 is used), for checking. */
  wristBend = 0;
  private tmpV = new THREE.Vector3();

  /** The fight state; while it holds a swing, the arms and body follow it. */
  combat: Combat | null = null;
  private atkSerial = 0;
  /** The attack pose being shown, and the one it is blending from. */
  private atkNow = newAtkPose();
  private atkFrom = newAtkPose();
  private atkSample: Sample = { fist: [0, 0, 0], a: 0, yaw: 0, lean: 0 };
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
  /** Per hand: the forearm's direction (elbow to wrist) in the hand's own space, in the bind pose. */
  private foreInHand = new Map<string, THREE.Vector3>();
  /** The sword hand's ordinary grip (its turn from the bind pose, standing): the wrist's neutral. */
  private gripD: THREE.Quaternion | null = null;

  /** Where the fist closes on the grip (sword units, from its middle), and how wide the fist is (metres). */
  private handAt = HAND_AT;
  private handSpan = 0.1;
  /** Sword drawn (in the right hand) or sheathed (on his back). */
  armed = true;
  /** Drawing or sheathing: how far through (0..1). */
  private sheath: { draw: boolean; u: number } | null = null;
  /** The sword's own move between back and hand: from where (character space), and how far. */
  private swordMove: { pos: THREE.Vector3; quat: THREE.Quaternion; u: number } | null = null;
  private sheathPose = newAtkPose();
  /** Drawing or sheathing the sword (the player waits for it before another). */
  get sheathing() {
    return !!this.sheath;
  }
  private armedW = 1;
  private swordInHand = true;
  private swordHand: { parent: THREE.Object3D; pos: THREE.Vector3; quat: THREE.Quaternion; scale: THREE.Vector3 } | null = null;
  private swordBack: { parent: THREE.Object3D; pos: THREE.Vector3; quat: THREE.Quaternion; scale: THREE.Vector3 } | null = null;
  /** Motion-captured clips fitted to this skeleton (null: code walk only). */
  private mocap: Mocap | null = null;
  private clipPhase = 0;
  /** Feet put down so far (walking or running), for the sound of them. */
  steps = 0;
  /**
   * Which way he walks, from the way he faces (radians, + to his left): not
   * 0 when he keeps his eyes on a target and side-steps or backs away.
   */
  moveAngle = 0;
  /** The way he steps, eased: x to his left, z ahead (a unit, or shorter while it changes). */
  private stepX = 0;
  private stepZ = 1;
  private drinkLast = 0;
  private drinkFade = 0;
  /** Seconds into drinking from the flask, or -1. */
  drinking = -1;
  private flask = buildFlask();
  private idleTime = 0;
  private clipPose: THREE.Quaternion[][] = [];
  /** Seconds since he fell (the death clip plays over everything), or -1 while he lives. */
  dying = -1;
  private clipPos: THREE.Vector3[] = [];
  private clipBones: THREE.Bone[] = [];
  /** Which clip bones are the sword arm (kept in the code's carry while the sword is drawn). */
  private swordArm: boolean[] = [];
  /** Which clip bones are the upper body (spine, head, arms): what the sheathe clip moves. */
  private upperBody: boolean[] = [];
  /** Mixamo's sheathe, if it loaded (else a short code gesture). */
  private sheatheClip: Clip | null = null;

  private ankleY(name: string): number {
    const j = this.joints.get(name);
    if (!j) return 0;
    j.bone.getWorldPosition(this.tmpV);
    return this.root.worldToLocal(this.tmpV).y;
  }

  constructor(textureSize: number) {
    this.sword = buildSword(textureSize);
  }

  async load(url: string, onProgress?: (f: number) => void, mocapUrl?: string): Promise<void> {
    // The clips download alongside the model; without them he walks in code.
    const mocapFile = mocapUrl
      ? fetch(mocapUrl)
          .then((r) => (r.ok ? (r.json() as Promise<MocapFile>) : null))
          .catch(() => null)
      : Promise.resolve(null);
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
    this.root.add(model, this.flask);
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
    for (const side of ['Left', 'Right']) {
      const hj = this.joints.get(`${side}Hand`);
      if (!hj || !this.joints.has(`${side}ForeArm`)) continue;
      const dir = this.dirOf(`${side}ForeArm`, `${side}Hand`);
      this.foreInHand.set(side, dir.applyQuaternion(hj.parentRest.clone().multiply(hj.rest).invert()));
    }
    // Fit the clips while the skeleton still stands in its bind pose.
    const file = await mocapFile;
    if (file) {
      try {
        this.mocap = new Mocap(file, this.joints, this.root);
        this.clipBones = this.mocap.names.map((n) => this.joints.get(n)!.bone);
        this.swordArm = this.mocap.names.map((n) => ['RightShoulder', 'RightArm', 'RightForeArm', 'RightHand'].includes(n));
        this.upperBody = this.mocap.names.map((n) => !/^(Hips|Left(UpLeg|Leg|Foot|ToeBase)|Right(UpLeg|Leg|Foot|ToeBase))$/.test(n));
        this.sheatheClip = this.mocap.clips.get('sheathe') ?? null;
        for (let i = 0; i < 8; i++) this.clipPose.push(this.clipBones.map(() => new THREE.Quaternion()));
        for (let i = 0; i < 8; i++) this.clipPos.push(new THREE.Vector3());
      } catch (e) {
        console.warn('Motion clips could not be fitted; using the code walk.', e);
        this.mocap = null;
      }
    }
    this.computeBasePose();
    this.measureLegs();
    this.applyPose(0, 0);
    model.updateMatrixWorld(true);
    this.attachSword();
    this.mountSwordOnBack();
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
    this.poseDt = dt;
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
    const lift = moving * lerp(0.12, 0.4, run);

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
        // Lift: rises smoothly from the toe-off, highest at mid-swing,
        // as the knee drives through (not a heel flicked up behind), then lands.
        fy = lift * 16 * u * u * (1 - u) * (1 - u);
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
      // A heavy swing is taken from a wide stance: the legs open out.
      const wide = aw * (this.combat?.attack?.wide ?? 0) * D;
      const inward = ((2.5 + moving * 3.5) * D - wide) * (f.side === 'Left' ? -1 : 1);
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
      // The knee folds no further than a real one does in a stride (about 75°
      // walking, 90° running): past that the armoured knee crushes the mesh.
      const maxFold = lerp(75, 90, run * moving) * D;
      const dFold = Math.sqrt(leg.a * leg.a + leg.b * leg.b + 2 * leg.a * leg.b * Math.cos(maxFold));
      const d = Math.max(leg.dRest - k * Math.log(1 + Math.exp((leg.dRest - raw) / k)) - 0.004, dFold);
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
      // The sole stays flat on the ground however wide the legs open.
      // In the swing the toes come up (the ankle flexes) so they clear the
      // ground as the foot passes under the body, rather than scuffing it.
      this.setJoint(`${f.side}Foot`, this.qx(lerp(flat, lerp(-0.22, 0.12, run) * moving, f.free), 0, wide * (f.side === 'Left' ? -1 : 1)));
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
    this.setJoint('neck', this.qx(-(lean + hipLean + al) * 0.5, turn * 0.3 - ay * 0.35, 0));
    this.setJoint('Head', this.qx(-(lean + hipLean + al) * 0.35 + Math.sin(this.time * 0.4) * 0.02 * (1 - moving), turn * 0.2, 0));

    // The legs were solved for a hip at height hh above the ground.
    if (this.model && this.legs) this.model.position.set(0, this.hipH - aw * atk.drop - this.legs.rest + breathe * 0.004, 0);

    if (!(aw > 0.001 || atk.two > 0.001) && speed < 0.1) {
      // Standing with the sword: remember how the hand holds it. A wrist in
      // a swing bends only a little away from this. (Taken from the code
      // pose, before any clip, so swings keep the grip they were made for.)
      const hj = this.joints.get('RightHand');
      if (hj) (this.gripD ??= new THREE.Quaternion()).copy(hj.rest).invert().multiply(hj.bone.quaternion);
    }

    // The clips drive the body except where a swing takes over.
    if (this.mocap) this.applyClips(speed, dt, 1 - aw);

    if (this.fistMesh) this.fistMesh.morphTargetInfluences![0] = atk.unarmed ? smooth01(aw * 2) : 0;
    const clip = this.combat?.attack?.clip ? this.mocap?.clips.get(this.combat.attack.clip) : undefined;
    // Once an attack is over, or cut short, the next one must not blend from it.
    if (!(aw > 0.001 && clip)) this.punch = null;
    if (aw > 0.001 && clip) this.applyAttackClip(clip, aw);
    else if (atk.unarmed && aw > 0.001) this.applyFistArms();
    else if (aw > 0.001 || atk.two > 0.001) this.applyAttackArms();
    else if (this.sheath && this.sheatheClip) this.applySheatheClip();
    else if (this.sheath) this.applySheathArm();
    else this.lastRoll = 0;
    this.applyDrink(dt);
    if (this.dying >= 0) this.applyDeathClip();
    // After the arm is posed, so the sword changes hands where the hand really is.
    this.placeSword(dt);
    this.glideSword(dt);
    this.tuckSword(dt, this.combat?.attack?.dodge ? aw : 0);
  }

  private wristNow = 0;
  private wristFrom = 0;
  private wristSerial = -1;

  /** How the sword is turned in the fist while rolling (character space), eased. */
  private rollTilt = new THREE.Quaternion();

  /**
   * Rolling with the sword drawn: the clip's hand would drive a metre of
   * blade into the ground and through his own body. So, as he goes low, it
   * pivots in the fist to point out from the body and upwards, its tip
   * kept above the ground, by weight `w` (and eased, so it never snaps).
   */
  private tuckSword(dt: number, w: number) {
    const hand = this.swordHand;
    const hips = this.joints.get('Hips')?.bone;
    if (!hand || !hips || !this.swordInHand || this.swordMove) {
      this.rollTilt.identity();
      return;
    }
    const target = _tuckQ.identity();
    this.sword.quaternion.copy(hand.quat);
    if (w > 0.001) {
      this.root.updateMatrixWorld(true);
      const H = this.cPos(this.sword, _tuckH);
      const tip = this.root.worldToLocal(this.sword.localToWorld(_tuckT.set(0, GRIP_LEN / 2 + 0.018 + BLADE_LEN, 0)));
      const L = tip.distanceTo(H);
      const b = tip.sub(H).normalize();
      // Away from the middle of the body, and up: only as the body goes
      // low (upright, the clip's own way of holding it is right).
      const hc = this.cPos(hips, _tuckC);
      const rest = this.legs?.rest ?? 0.95;
      const low = smooth01((0.85 * rest - hc.y) / (0.3 * rest));
      const want = H.clone().sub(hc).normalize();
      want.y += 0.6;
      want.normalize().multiplyScalar(low).addScaledVector(b, 1 - low).normalize();
      // The tip stays 8 cm above the ground.
      const minY = Math.min(1, (0.08 - H.y) / L);
      if (want.y < minY) {
        const flat = Math.hypot(want.x, want.z) || 1;
        const k = Math.sqrt(Math.max(0, 1 - minY * minY)) / flat;
        want.set(want.x * k, minY, want.z * k);
      }
      target.setFromUnitVectors(b, want);
      target.slerp(_tuckI, 1 - w);
    }
    if (dt > 0) this.rollTilt.slerp(target, 1 - Math.exp(-25 * dt));
    else this.rollTilt.copy(target);
    if (this.rollTilt.w > 0.99999) return;
    // A character-space turn of the sword, into the hand's own space.
    const hq = this.cQuat(this.sword.parent!, _tuckP);
    this.sword.quaternion.copy(hq.clone().invert().multiply(this.rollTilt).multiply(hq).multiply(hand.quat));
  }

  // ------------------------------------------------------------ clips

  /**
   * Idle, walk and run from the motion-captured clips: blended by speed
   * (idle into walk into run, stride for stride), and between the sheathed
   * and sword-drawn sets as he draws or sheathes. `w` is how much of the
   * body the clips have (less while a swing takes over).
   */
  private applyClips(speed: number, dt: number, w: number) {
    const m = this.mocap!;
    const target = this.armed ? 1 : 0;
    this.armedW += (target - this.armedW) * (dt > 0 ? 1 - Math.exp(-dt * 8) : 1);
    if (w < 0.001) return;
    // Drawn, he moves like the sheathed set, the sword arm holding the
    // code's carry (see below). Mixamo's greatsword clips don't suit him: the
    // idle fidgets, the walk holds the sword up two-handed, and the run is
    // lopsided (the hips dip on the right foot and the left stride is short,
    // which reads as a limp).
    const sets: [Clip, Clip, Clip, typeof GAIT.plain][] = [
      [m.clips.get('idle')!, m.clips.get('walk')!, m.clips.get('run')!, GAIT.plain],
      [m.clips.get('idle')!, m.clips.get('walk')!, m.clips.get('run')!, GAIT.sword],
    ];
    // Playback speed that keeps the planted foot still on the ground, within
    // limits (much faster or slower than filmed looks wrong; a little foot
    // slide is the lesser evil).
    const rate = (c: Clip) => Math.min(1.45, Math.max(0.5, speed / c.speed)) / c.duration;
    let cycles = 0;
    const weights: [number, number][] = [];
    sets.forEach(([, walk, run, g], s) => {
      const tWalk = smooth01(speed / g.walk);
      const tRun = smooth01((speed - g.walk) / (g.run - g.walk));
      weights.push([tWalk, tRun]);
      // Both sets share one stride phase, each weighted by how drawn the sword is.
      cycles += lerp(rate(walk), rate(run), tRun) * (s ? this.armedW : 1 - this.armedW);
    });
    // Eyes on a target: the side-steps and the backward walk, each a walk
    // and a run mixed to match his pace, and mixed with one another for the
    // ways between. All of them start a stride on the same foot.
    if (dt > 0) {
      const k = 1 - Math.exp(-dt * 10);
      const a = speed > 0.2 ? this.moveAngle : 0;
      this.stepX += (Math.sin(a) - this.stepX) * k;
      this.stepZ += (Math.cos(a) - this.stepZ) * k;
    }
    const ways: [number, string][] = [
      [Math.max(0, this.stepZ), ''],
      [Math.max(0, this.stepX), 'left'],
      [Math.max(0, -this.stepX), 'right'],
      [Math.max(0, -this.stepZ), 'back'],
    ];
    const total = Math.max(1, ways.reduce((sum, [v]) => sum + v, 0));
    const aside = ways
      .slice(1)
      .filter(([v]) => v > 0.02)
      .map(([v, n]) => {
        const slow = m.clips.get(`${n}Walk`);
        const fast = m.clips.get(`${n}Run`);
        if (!slow || !fast) return null;
        const mix = Math.min(1, Math.max(0, (speed - slow.speed) / (fast.speed - slow.speed)));
        const pace = speed / lerp(slow.speed, fast.speed, mix);
        return { v: v / total, slow, fast, mix, rate: Math.max(0.5, pace) * lerp(1 / slow.duration, 1 / fast.duration, mix) };
      })
      .filter((x) => x !== null);
    const asideW = aside.reduce((sum, x) => sum + x.v, 0);
    cycles = cycles * (1 - asideW) + aside.reduce((sum, x) => sum + x.v * x.rate, 0);
    if (dt > 0) {
      const was = this.clipPhase;
      const now = was + cycles * dt;
      if (speed > 0.4 && Math.floor(now * 2) !== Math.floor(was * 2)) this.steps++;
      this.clipPhase = ((now % 1) + 1) % 1;
      this.idleTime += dt;
    }
    const P = this.clipPose;
    const X = this.clipPos;
    sets.forEach(([idle, walk, run], s) => {
      const [tWalk, tRun] = weights[s];
      const a = s * 3;
      idle.sample(this.idleTime / idle.duration, P[a], X[a]);
      walk.sample(this.clipPhase, P[a + 1], X[a + 1]);
      run.sample(this.clipPhase, P[a + 2], X[a + 2]);
      // Into slot a: idle -> walk -> run.
      for (let k = 0; k < P[a].length; k++) P[a][k].slerp(P[a + 1][k], tWalk).slerp(P[a + 2][k], tRun);
      X[a].lerp(X[a + 1], tWalk).lerp(X[a + 2], tRun);
    });
    if (asideW > 0.01) {
      // Each into slot 5 (slot 4 for its run), gathered in slot 2 by share, then over the walk of both sets.
      let sum = 0;
      for (const x of aside) {
        x.slow.sample(this.clipPhase, P[5], X[5]);
        x.fast.sample(this.clipPhase, P[4], X[4]);
        sum += x.v;
        for (let k = 0; k < P[5].length; k++) {
          P[5][k].slerp(P[4][k], x.mix);
          if (sum === x.v) P[2][k].copy(P[5][k]);
          else P[2][k].slerp(P[5][k], x.v / sum);
        }
        X[5].lerp(X[4], x.mix);
        if (sum === x.v) X[2].copy(X[5]);
        else X[2].lerp(X[5], x.v / sum);
      }
      for (const s of [0, 1]) {
        const on = asideW * weights[s][0];
        for (let k = 0; k < P[2].length; k++) P[s * 3][k].slerp(P[2][k], on);
        X[s * 3].lerp(X[2], on);
      }
    }
    // Sheathed (slot 0) to drawn (slot 3), then over the code pose by w.
    // Sword drawn and not running, the sword arm keeps the code's carry:
    // the fist firm at the crossguard, the blade forward and down.
    // (Running too: the greatsword run rests the blade on the shoulder, which
    // cuts into this knight's far bulkier pauldron.)
    const carry = this.armedW;
    // Sheathed and standing, the right arm hangs relaxed at his side (the
    // clip's idle holds it bent and out, which looks wrong with the closed
    // gauntlet); walking, it swings with the clip.
    const hang = (1 - this.armedW) * (1 - weights[0][0]);
    const bones = this.clipBones;
    for (let k = 0; k < bones.length; k++) {
      P[0][k].slerp(P[3][k], this.armedW);
      bones[k].quaternion.slerp(P[0][k], this.swordArm[k] ? w * (1 - carry) * (1 - hang) : w);
    }
    // The carried arm swings with the clip's stride (the code's arm swing
    // runs off this phase: 0 = left foot landing, right arm forward).
    this.phase = this.clipPhase;
    X[0].lerp(X[3], this.armedW);
    if (this.model) this.model.position.lerp(X[0], w);
  }

  /**
   * Drinking, made for his own build (a filmed man's drink put this one's
   * fist in his eyes): the left hand goes to the belt, brings the flask up
   * in front of him, tips it at his lips while the head goes back a little,
   * and puts it away. The legs walk on and the sword arm keeps its carry.
   */
  private applyDrink(dt: number) {
    this.flask.visible = false;
    // Cut short (a blow), the arm lets go of it quickly rather than at once.
    if (this.drinking >= 0) {
      this.drinkLast = this.drinking;
      this.drinkFade = 1;
    } else this.drinkFade = Math.max(0, this.drinkFade - dt / 0.15);
    const fade = smooth01(this.drinkFade);
    if (fade <= 0) return;
    const t = this.drinkLast;
    const D = DRINK;
    const hips = this.joints.get('Hips')?.bone;
    const neck = this.joints.get('neck')?.bone;
    const head = this.joints.get('Head');
    const arm = ['LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand'].map((n) => this.joints.get(n)?.bone);
    const [, , fore, hand] = arm;
    const palm = this.palmN.Left;
    const along = this.foreInHand.get('Left');
    if (!hips || !neck || !head || !fore || !hand || !palm || !along) return;
    const V = () => new THREE.Vector3();
    const ramp = (a: number, b: number) => smooth01((t - a) / (b - a));
    // On the arm from the belt to the belt; `up`: 0 at the belt, 1 at his lips.
    const on = ramp(0, D.take) * (1 - ramp(D.stow, D.dur)) * fade;
    const up = ramp(D.take, D.sip) * (1 - ramp(D.done, D.stow));
    this.root.updateMatrixWorld(true);

    // Eyes to the belt for a moment, then the head back as the flask tips.
    const back = ramp(D.sip - 0.18, D.sip + 0.3) * (1 - ramp(D.done - 0.08, D.done + 0.26));
    const down = ramp(0.04, D.take) * (1 - ramp(D.take, D.sip - 0.1));
    const swallow = Math.sin(Math.max(0, t - D.sip - 0.1) * 13) * 0.018 * back;
    const nod = (down * 0.2 - back * 0.4 + swallow) * fade;
    const side = V().set(1, 0, 0);
    for (const [b, k] of [[neck, 0.45], [head.bone, 0.55]] as const) this.turnBone(b, new THREE.Quaternion().setFromAxisAngle(side, nod * k));

    // Where the flask is and which way its neck points.
    const hq = this.cQuat(head.bone, new THREE.Quaternion()).multiply(head.rest.clone().invert().multiply(head.parentRestInv));
    const mouth = this.cPos(head.bone, V()).add(V().set(...MOUTH).applyQuaternion(hq));
    const tip = 0.12 + 0.5 * back;
    // (He seldom stands square: his head's and his hips' own ways forward count.)
    const turned = (q: THREE.Quaternion) => {
      const f = V().set(0, 0, 1).applyQuaternion(q);
      return new THREE.Quaternion().setFromAxisAngle(_up, Math.atan2(f.x, f.z));
    };
    const faceQ = turned(hq);
    const hj = this.joints.get('Hips')!;
    const hipQ = turned(this.cQuat(hips, new THREE.Quaternion()).multiply(hj.rest.clone().invert().multiply(hj.parentRestInv)));
    const atLips = V().set(-0.22, -Math.sin(tip), -Math.cos(tip)).normalize().applyQuaternion(faceQ);
    const belt = this.cPos(hips, V()).add(V().set(...BELT).applyQuaternion(hipQ));
    const lips = mouth.clone().addScaledVector(atLips, -FLASK_NECK);
    // Up in front of him, not through his chest.
    const out = belt.clone().lerp(lips, 0.55).add(V().set(0.05, 0, 0.16).applyQuaternion(faceQ));
    const F0 = belt.multiplyScalar((1 - up) ** 2).addScaledVector(out, 2 * up * (1 - up)).addScaledVector(lips, up * up);

    const was = arm.map((b) => b!.quaternion.clone());
    const pole = V().set(lerp(0.75, 0.4, up), -0.85, lerp(-0.45, 0.25, up)).normalize().applyQuaternion(hipQ);
    // The hand's own axes: along it, out of the palm, and across it (where the neck points).
    const frame = (f: THREE.Vector3, u: THREE.Vector3) => new THREE.Matrix4().makeBasis(f, u, V().crossVectors(f, u));
    const own = along.clone().normalize();
    const n0 = palm.clone().addScaledVector(own, -palm.dot(own)).normalize();
    const ownInv = new THREE.Quaternion().setFromRotationMatrix(frame(own, V().crossVectors(n0, own))).invert();
    const F = V();
    const n = V();
    const at = V();
    const held = () => {
      const q = this.cQuat(hand, new THREE.Quaternion());
      F.copy(own).applyQuaternion(q);
      n.copy(n0).applyQuaternion(q);
      return this.cPos(hand, at).addScaledVector(F, 0.085).addScaledVector(n, 0.03);
    };
    // The hand lies forwards at the belt and nearly upright before his mouth, and turns evenly from one to the other.
    const lie = (f: THREE.Vector3, u: THREE.Vector3) => new THREE.Quaternion().setFromRotationMatrix(frame(f.addScaledVector(u, -f.dot(u)).normalize(), u));
    const pose = lie(V().set(-0.15, -0.5, 0.8).applyQuaternion(hipQ), V().set(-0.1, 0.85, 0.5).normalize().applyQuaternion(hipQ));
    pose.slerp(lie(V().set(-0.35, 0.9, 0.1).applyQuaternion(faceQ), atLips.clone()), up);
    const to = V().set(1, 0, 0).applyQuaternion(pose);
    const U = V().set(0, 1, 0).applyQuaternion(pose);
    const miss = V();
    const rest = this.joints.get('LeftHand')!.rest;
    for (let k = 0; k < 4; k++) {
      F.copy(to);
      n.crossVectors(F, U);
      this.reachArm('Left', F0.clone().addScaledVector(F, -0.085).addScaledVector(n, -0.03).add(miss), pole);
      const want = new THREE.Quaternion().setFromRotationMatrix(frame(F, U)).multiply(ownInv);
      // The forearm turns the hand over; the wrist only bends the rest of the way, as far as one can.
      hand.quaternion.copy(rest);
      hand.updateMatrixWorld(true);
      const a = this.cPos(hand, V()).sub(this.cPos(fore, V())).normalize();
      const is = n0.clone().applyQuaternion(this.cQuat(hand, new THREE.Quaternion()));
      is.addScaledVector(a, -is.dot(a));
      const be = n.clone().addScaledVector(a, -n.dot(a));
      this.turnBone(fore, new THREE.Quaternion().setFromAxisAngle(a, Math.atan2(V().crossVectors(is, be).dot(a), is.dot(be))));
      this.turnBone(hand, want.multiply(this.cQuat(hand, new THREE.Quaternion()).invert()));
      const bent = hand.quaternion.angleTo(rest);
      if (bent > 0.95) hand.quaternion.slerp(rest, 1 - 0.95 / bent);
      hand.updateMatrixWorld(true);
      // What the wrist could not do moves the flask: make up for it.
      miss.add(F0).sub(held()).clampLength(0, 0.1);
    }
    arm.forEach((b, k) => b!.quaternion.copy(was[k].slerp(b!.quaternion, on)));
    this.root.updateMatrixWorld(true);
    held();
    if (this.fistMesh) this.fistMesh.morphTargetInfluences![0] = ramp(D.take - 0.12, D.take) * (1 - ramp(D.stow, D.stow + 0.12)) * fade;
    this.flask.visible = this.drinking >= 0 && t > D.take - 0.04 && t < D.stow + 0.04;
    this.flask.position.copy(at);
    this.flask.quaternion.setFromUnitVectors(_up, V().crossVectors(n, F).normalize());
  }

  /** Sword in the hand when drawn, across his back when sheathed: start a draw or a sheathe when that changes. */
  private placeSword(dt: number) {
    if (!this.swordHand || !this.swordBack) return;
    // A swing needs the sword in hand at once: finish any draw on the spot.
    // (A punch leaves it on the back.)
    const atk = this.combat?.attack;
    if (atk) {
      this.sheath = null;
      if (!atk.unarmed && !atk.dodge && !atk.flinch && !atk.bare && !this.swordInHand) this.moveSword(true, false);
      return;
    }
    if (!this.sheath && this.armed !== this.swordInHand) this.sheath = { draw: this.armed, u: 0 };
    if (this.sheath && dt > 0) {
      const sh = this.sheath;
      const before = sh.u;
      const clip = !!this.sheatheClip;
      sh.u = Math.min(1, sh.u + dt / (clip ? CLIP_SHEATHE.dur : SHEATH_DUR));
      // The sword changes place at once: as it goes into the scabbard (or
      // comes out) in the clip, or while the hand is low in the gesture.
      const swapAt = CLIP_SHEATHE.swap / CLIP_SHEATHE.end;
      const at = clip ? (sh.draw ? 1 - swapAt : swapAt) : sh.draw ? DRAW_SWAP : SHEATHE_SWAP;
      if (before < at && sh.u >= at) this.moveSword(sh.draw, false);
      if (sh.u >= 1) this.sheath = null;
    }
  }

  /** Put the sword in the hand or on the back; `glide`: blend it there over a moment instead of jumping. */
  private moveSword(toHand: boolean, glide: boolean) {
    const to = toHand ? this.swordHand! : this.swordBack!;
    if (glide) {
      this.root.updateMatrixWorld(true);
      this.swordMove = { pos: this.cPos(this.sword, new THREE.Vector3()), quat: this.cQuat(this.sword, new THREE.Quaternion()), u: 0 };
    }
    to.parent.add(this.sword);
    this.sword.position.copy(to.pos);
    this.sword.quaternion.copy(to.quat);
    this.sword.scale.copy(to.scale);
    this.swordInHand = toHand;
  }

  /** While the sword glides into its new place, show it part way between. */
  private glideSword(dt: number) {
    const m = this.swordMove;
    if (!m) return;
    m.u = Math.min(1, m.u + dt / 0.12);
    const to = this.swordInHand ? this.swordHand! : this.swordBack!;
    this.sword.position.copy(to.pos);
    this.sword.quaternion.copy(to.quat);
    if (m.u >= 1) {
      this.swordMove = null;
      return;
    }
    this.root.updateMatrixWorld(true);
    const k = smooth01(m.u);
    const pos = m.pos.clone().lerp(this.cPos(this.sword, new THREE.Vector3()), k);
    const quat = m.quat.clone().slerp(this.cQuat(this.sword, new THREE.Quaternion()), k);
    // From character space into the parent's space.
    const parent = this.sword.parent!;
    this.root.localToWorld(pos);
    parent.worldToLocal(pos);
    this.sword.position.copy(pos);
    const pq = this.cQuat(parent, new THREE.Quaternion()).invert();
    this.sword.quaternion.copy(pq.multiply(quat));
  }

  /** Clip time (seconds) of the sheathe clip for how far through a draw or sheathe `u` is. */
  private sheatheTime(sh: { draw: boolean; u: number }) {
    return (sh.draw ? 1 - sh.u : sh.u) * CLIP_SHEATHE.end;
  }

  /** Pose the upper body from the sheathe clip at clip time `t`, by weight `w`. */
  private poseSheatheClip(t: number, w: number) {
    const c = this.sheatheClip!;
    const P = this.clipPose[5];
    const f = Math.min(t * c.fps, c.frames - 1);
    c.sample(f / c.frames, P, this.clipPos[5]);
    const bones = this.clipBones;
    for (let k = 0; k < bones.length; k++) if (this.upperBody[k]) bones[k].quaternion.slerp(P[k], w);
  }

  /**
   * Drawing or sheathing with Mixamo's clip: the upper body plays it (forward
   * to sheathe, backwards to draw) while the legs keep walking or standing.
   * It eases in and out of the ordinary carry at either end, and is fully the
   * clip at the moment the sword changes place, so the sword doesn't jump.
   */
  private applySheatheClip() {
    const sh = this.sheath!;
    const t = this.sheatheTime(sh);
    const { end, fadeIn, fadeOut } = CLIP_SHEATHE;
    // Weight by clip time: in over the clip's opening, out over its close.
    const w = Math.min(smooth01(t / fadeIn), 1 - smooth01((t - (end - fadeOut)) / fadeOut));
    this.poseSheatheClip(t, w);
    this.root.updateMatrixWorld(true);
  }

  /**
   * The sword arm drawing or sheathing: a short gesture up to the right
   * shoulder and back down (see the keys). Legs and body keep walking on
   * their clips.
   */
  private applySheathArm() {
    const sh = this.sheath;
    if (!sh || !this.swordBack) return;
    // Times in the draw (a sheathe runs it backwards).
    const u = sh.draw ? sh.u : 1 - sh.u;
    // The hand holds as for the sword carry (the empty-handed walk turns it
    // otherwise), so the sword lies the same way drawing as sheathing.
    this.setJoint('RightHand', this.swordWrist);
    // Keys: [u, fist, blade direction, elbow direction].
    // A short gesture: the hand goes up to the hilt over the right shoulder
    // and back down. The sword changes place while the hand is low (see
    // DRAW_SWAP), so it never turns in the hand.
    // Where the wrist goes: up in front of the right shoulder.
    const up = new THREE.Vector3(-0.2, 1.32, 0.1);
    const keys: [number, THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [
      // The hand keeps its grip; only the wrist's place and the elbow are given.
      [0.0, up, new THREE.Vector3(0, 1, 0), new THREE.Vector3(-0.5, -0.8, 0.3)],
      [1.0, up, new THREE.Vector3(0, 1, 0), new THREE.Vector3(-0.5, -0.8, 0.3)],
    ];
    let i = 0;
    while (i < keys.length - 2 && u > keys[i + 1][0]) i++;
    const [u0, f0, b0, p0] = keys[i];
    const [u1, f1, b1, p1] = keys[i + 1];
    const k = smooth01((u - u0) / (u1 - u0));
    const pose = this.sheathPose;
    pose.fist.copy(f0).lerp(f1, k);
    pose.frame.copy(frameAlong(b0)).slerp(frameAlong(b1), k);
    // How much the arm follows this path rather than the clip or the carry.
    pose.w = u < 0.45 ? smooth01(u / 0.45) : u > 0.55 ? 1 - smooth01((u - 0.55) / 0.45) : 1;
    pose.two = 0;
    // Wrist placed from the fist and how the hand holds the sword; elbow given.
    const sh0 = this.cPos(this.joints.get('RightArm')!.bone, new THREE.Vector3());
    pose.arm = true;
    pose.wrist.copy(pose.fist).sub(sh0);
    pose.elbow.copy(p0).lerp(p1, k).normalize();
    const keep = this.atkNow;
    this.atkNow = pose;
    this.applyAttackArms();
    this.atkNow = keep;
  }

  /**
   * Work out where the sheathed sword sits: across the back, the hilt above
   * the right shoulder and the blade down towards the left hip. It hangs from
   * the chest bone, so it moves with him.
   */
  private mountSwordOnBack() {
    const chest = this.joints.get('Spine')?.bone;
    // The shoulder joints themselves (the "Shoulder" bones start at the neck).
    const rs = this.joints.get('RightArm')?.bone;
    const ls = this.joints.get('LeftArm')?.bone;
    if (!chest || !rs || !ls || !this.sword.parent) return;
    this.swordHand = { parent: this.sword.parent, pos: this.sword.position.clone(), quat: this.sword.quaternion.clone(), scale: this.sword.scale.clone() };
    this.root.updateMatrixWorld(true);
    const r = this.cPos(rs, new THREE.Vector3());
    const l = this.cPos(ls, new THREE.Vector3());
    const c = this.cPos(chest, new THREE.Vector3());
    // Grip centre behind the right shoulder blade; blade down and across,
    // clear of the back plate and the cape (which reach about 22 cm behind
    // the spine).
    const at = new THREE.Vector3(lerp(c.x, r.x, 0.6), Math.max(r.y, l.y) + 0.04, c.z - 0.31);
    const B = new THREE.Vector3(0.3, -1, 0).normalize();
    const X = new THREE.Vector3().crossVectors(B, new THREE.Vector3(0, 0, 1)).normalize();
    const Z = new THREE.Vector3().crossVectors(X, B);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, B, Z));
    // Character-space size: the sword's world size over the character's.
    const s = this.sword.getWorldScale(new THREE.Vector3()).x / this.root.getWorldScale(new THREE.Vector3()).x;
    const want = new THREE.Matrix4().compose(at, q, new THREE.Vector3(s, s, s)).premultiply(this.root.matrixWorld);
    const local = new THREE.Matrix4().copy(chest.matrixWorld).invert().multiply(want);
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    local.decompose(pos, quat, scale);
    this.swordBack = { parent: chest, pos, quat, scale };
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
    // Blends in over a little more than the time to the first key, so the
    // swing is already moving as it takes over (no stop at the first key).
    const kIn = smooth01(c.t / (a.keys[0].t * 1.5));
    const kOut = 1 - smooth01((c.t - last) / (a.dur - last));
    // The swing plane gives the blade direction; the edge leads the motion.
    const r = s.a * (Math.PI / 180);
    const B = this.v1.set(...a.ahead).multiplyScalar(Math.cos(r)).addScaledVector(this.v2.set(...a.side), Math.sin(r)).normalize();
    const X = this.v3
      .set(...a.ahead)
      .multiplyScalar(Math.sin(r))
      .addScaledVector(this.v2.set(...a.side), -Math.cos(r))
      .multiplyScalar(a.edge);
    if (s.dir) {
      // The key gives the blade direction itself; the hand works out how to
      // hold it (applyAttackArms), so the edge here is only a placeholder.
      B.set(s.dir[0], s.dir[1], s.dir[2]).normalize();
      X.set(0, 1, 0).cross(B);
      if (X.lengthSq() < 1e-4) X.set(1, 0, 0);
    }
    X.addScaledVector(B, -X.dot(B)).normalize();
    const Z = this.v4.crossVectors(X, B);
    const Q = this.q1.setFromRotationMatrix(this.m1.makeBasis(X, B, Z));
    const F = this.v5.set(s.fist[0], s.fist[1], s.fist[2]);
    // Arms from a filmed swing, when the keys carry them.
    now.arm = !!s.wrist;
    now.unarmed = !!a.unarmed || (!!a.bare && !this.armed);
    if (s.wrist && s.elbow && s.lElbow) {
      now.wrist.fromArray(s.wrist);
      now.elbow.fromArray(s.elbow).normalize();
      now.lElbow.fromArray(s.lElbow).normalize();
    }
    if (s.lWrist) now.lWrist.fromArray(s.lWrist);
    // Hips sink as the body leans into the strike.
    // A heavy swing is done from bent knees throughout, sinking further into the strike.
    const drop = a.drop * Math.min(1, Math.max(a.heavy ? 0.55 : 0, s.lean / 15));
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
  private aimUpperArm(side: string, bone: THREE.Object3D, want: THREE.Vector3) {
    const j = this.joints.get(`${side}Arm`)!;
    const bind = this.armBind.get(side);
    if (!bind) {
      this.aimBone(bone, this.cPos(this.joints.get(`${side}ForeArm`)!.bone, new THREE.Vector3()).sub(this.cPos(bone, new THREE.Vector3())), want);
      return;
    }
    // The chest's own turn since the bind pose.
    const parentQ = this.cQuat(bone.parent!, new THREE.Quaternion());
    const chestDelta = parentQ.clone().multiply(j.parentRestInv);
    const local = want.clone().normalize().applyQuaternion(chestDelta.clone().invert());
    const R = new THREE.Quaternion().setFromUnitVectors(bind, local);
    this.toParent(j, R, this.tmpQ);
    bone.quaternion.copy(this.tmpQ).multiply(j.rest);
    bone.updateMatrixWorld(true);
  }

  /**
   * Two-bone arm IK: put the wrist at W with the elbow bending towards
   * `pole`, then (sword hand) turn the hand so the sword lies along `frame`.
   */
  private reachArm(side: 'Left' | 'Right', W: THREE.Vector3, pole: THREE.Vector3) {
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
    const p = pole.clone().addScaledVector(n, -pole.dot(n)).normalize();
    const E = S.clone().addScaledVector(n, a * cosA).addScaledVector(p, a * sinA);
    const Wc = S.clone().addScaledVector(n, d);
    this.aimUpperArm(side, arm, E.clone().sub(S));
    const E1 = this.cPos(fore, new THREE.Vector3());
    const H1 = this.cPos(hand, new THREE.Vector3());
    this.aimBone(fore, H1.sub(E1), Wc.sub(E1));
  }

  private applyAttackArms() {
    const atk = this.atkNow;
    const w = atk.w;
    this.root.updateMatrixWorld(true);
    const hand = this.joints.get('RightHand')?.bone;
    if (!hand) return;
    // Where the locomotion pose put the fist and the sword.
    const swordQ = this.cQuat(this.grip, new THREE.Quaternion());
    const fistNow = this.cPos(this.fistMark, new THREE.Vector3());
    const wristNow = this.cPos(hand, new THREE.Vector3());
    // Blend towards the attack's fist and sword frame by the weight.
    const F = fistNow.clone().lerp(atk.fist, w);
    const Q = swordQ.clone().slerp(atk.frame, w);
    // Swings keyed by blade direction: the hand's turn is worked out below,
    // so place the wrist using how the sword lay last frame.
    const byDir = !!this.combat?.attack?.keys[0].dir;
    const W = this.wristOff.clone().applyQuaternion(byDir && this.lastSwordQ ? swordQ.clone().slerp(this.lastSwordQ, w) : Q).add(F);
    if (atk.arm) {
      // Filmed swing: the wrist goes where the swordsman's did, measured
      // from this body's own shoulder.
      const sh = this.cPos(this.joints.get('RightArm')!.bone, new THREE.Vector3());
      W.copy(wristNow).lerp(sh.add(atk.wrist), w);
    }
    // Elbow: down and out normally; out to the side as the hand rises overhead.
    const high = Math.min(1, Math.max(0, (F.y - 1.3) / 0.35));
    // Arms raised: the collarbones lift with them, as real shoulders do.
    const fwdElbows = !!this.combat?.attack?.elbowsForward;
    // (Less for a filmed swing: its arms already carry the reach.)
    const lift = w * high * (atk.arm ? 8 : fwdElbows ? 24 : 16) * (Math.PI / 180);
    this.setJoint('RightShoulder', this.qx(0, 0, -lift));
    if (atk.two > 0.001) this.setJoint('LeftShoulder', this.qx(0, 0, lift * atk.two));
    this.root.updateMatrixWorld(true);
    // Elbow: down and a little out; as the hands go up, out and forward
    // (never pulled back behind the body).
    // Two-handed: elbows stay in front of the body, down and in when the
    // hands are low, forward and up when the hands are overhead.
    const pole = fwdElbows
      ? new THREE.Vector3(-0.25 - high * 0.1, -1 + high * 1.3, high * 1.0).normalize()
      : new THREE.Vector3(-0.6 - high * 0.3, -1 + high * 1.0, -0.3 + high * 0.8).normalize();
    const elbow = this.cPos(this.joints.get('RightForeArm')!.bone, new THREE.Vector3());
    const shoulder = this.cPos(this.joints.get('RightArm')!.bone, new THREE.Vector3());
    const curPole = elbow.sub(shoulder.add(wristNow).multiplyScalar(0.5));
    // Put the elbow where the forearm already points the way the hand needs
    // to hold the sword, so the wrist hardly has to bend.
    const fih = this.foreInHand.get('Right');
    if (atk.arm) pole.copy(atk.elbow);
    else if (byDir) {
      // Hands over on the left side: the right arm reaches across the face,
      // its elbow forward.
      const across = Math.min(1, Math.max(0, F.x / 0.16));
      pole.lerp(new THREE.Vector3(-0.15, -0.3, 1).normalize(), across).normalize();
    } else if (fih) {
      const handWant = Q.clone().multiply(this.grip.quaternion.clone().invert());
      const foreDir = fih.clone();
      if (this.gripD) foreDir.applyQuaternion(this.gripD.clone().invert());
      foreDir.applyQuaternion(handWant);
      const b = this.cPos(hand, new THREE.Vector3()).distanceTo(this.cPos(this.joints.get('RightForeArm')!.bone, new THREE.Vector3()));
      const sh = this.cPos(this.joints.get('RightArm')!.bone, new THREE.Vector3());
      const natural = W.clone().addScaledVector(foreDir, -b).sub(sh).normalize();
      pole.lerp(natural, 0.75).normalize();
    }
    pole.lerp(curPole.normalize(), 1 - w);
    this.reachArm('Right', W, pole);
    if (byDir) {
      const bIdle = new THREE.Vector3(0, 1, 0).applyQuaternion(swordQ);
      const bWant = new THREE.Vector3(0, 1, 0).applyQuaternion(atk.frame);
      const turn = new THREE.Quaternion().setFromUnitVectors(bIdle, bWant);
      this.aimBlade(bIdle.applyQuaternion(new THREE.Quaternion().slerp(turn, w)), w);
    } else {
      // Turn the hand so the sword lies along the wanted frame...
      // (Not in the draw/sheathe gesture: the hand keeps its grip, and the
      // sword is in it only at the start or end, while the hand is low.)
      if (!this.sheath) {
        const cur = this.cQuat(this.grip, new THREE.Quaternion());
        this.turnBone(hand, Q.clone().multiply(cur.invert()));
        // ...as far as a real wrist allows: the rest of the turn comes from the
        // forearm, and the sword follows the hand rather than the other way round.
        this.limitWrist('Right', w);
      }
    }
    (this.lastSwordQ ??= new THREE.Quaternion()).copy(this.cQuat(this.grip, new THREE.Quaternion()));

    // Two-handed: the left hand closes on the grip just above the right.
    if (atk.two > 0.001) {
      const sq = this.cQuat(this.grip, new THREE.Quaternion());
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(sq);
      const fist = this.cPos(this.fistMark, new THREE.Vector3());
      // The left hand closes just below the right (one fist-width), towards the pommel.
      const grip = fist.addScaledVector(up, -this.handSpan);
      const ls = this.cPos(this.joints.get('LeftArm')!.bone, new THREE.Vector3());
      const lw = this.cPos(this.joints.get('LeftHand')!.bone, new THREE.Vector3());
      const toShoulder = ls.clone().sub(grip).normalize();
      const target = grip.addScaledVector(toShoulder, 0.08);
      lw.lerp(target, atk.two);
      const lh = Math.min(1, Math.max(0, (grip.y - 1.3) / 0.35));
      const lPole = fwdElbows
        ? new THREE.Vector3(0.25 + lh * 0.1, -1 + lh * 1.3, lh * 1.0)
        : new THREE.Vector3(0.6 + lh * 0.3, -1 + lh * 1.0, -0.3 + lh * 0.8);
      // Reaching across to a grip on the right side, the left elbow comes
      // forward and down in front of the chest instead of out to the side.
      const across = Math.min(1, Math.max(0, -grip.x / 0.18));
      lPole.normalize().lerp(new THREE.Vector3(0.15, -0.55, 1).normalize(), across);
      if (atk.arm) lPole.copy(atk.lElbow);
      this.reachArm('Left', lw, lPole.normalize());
    }
  }

  /** The attack clip playing (and how far in, and how much), to blend out of when the next one chains on. */
  private punch: { clip: Clip; t: number; w: number; serial: number; dodge: boolean } | null = null;
  private punchFrom: { clip: Clip; t: number; dodge: boolean } | null = null;

  /**
   * How far forward the attack clip `name` has carried the body `t` seconds
   * in. The player moves the hero on by this, and the clip's body is drawn
   * that much less far ahead, so the feet stay where the clip puts them.
   */
  attackTravel(a: AttackDef, t: number) {
    const clip = a.clip && this.mocap?.clips.get(a.clip);
    if (!clip) return 0;
    const skip = a.skip ?? 0;
    return clip.travel(skip + t * (a.rate ?? 1)) - clip.travel(skip);
  }

  /**
   * An attack played from its motion-captured clip, whole body, by weight
   * `w`. Chained onto another, the first moments blend from where the
   * last one had got to (it carries on underneath), so there is no jump.
   */
  private applyAttackClip(clip: Clip, w: number) {
    const c = this.combat!;
    const at = (cl: Clip, t: number, P: THREE.Quaternion[], X: THREE.Vector3) => cl.sample(Math.min(t / cl.duration, (cl.frames - 1) / cl.frames), P, X);
    if (!this.punch || this.punch.serial !== c.serial) {
      const last = this.punch;
      this.punchFrom = last && last.w > 0.01 ? { clip: last.clip, t: last.t, dodge: last.dodge } : null;
      this.punch = { clip, t: 0, w, serial: c.serial, dodge: !!c.attack?.dodge };
    }
    // The clip's own time (some play faster than filmed).
    const ct = (c.attack?.skip ?? 0) + c.t * (c.attack?.rate ?? 1);
    this.punch.t = ct;
    this.punch.w = w;
    const P = this.clipPose[6];
    const X = this.clipPos[6];
    at(clip, ct, P, X);
    X.z -= clip.travel(ct);
    const from = this.punchFrom;
    if (from) {
      // Into a roll, the last swing stops where it was, and a body that was
      // leaning out over its front foot is brought back over his place
      // slowly, under the roll: quickly, he would jerk back before diving.
      const dodge = !!c.attack?.dodge;
      const k = smooth01(c.t / 0.15);
      const kx = dodge ? smooth01(c.t / 0.6) : from.dodge ? smooth01(c.t / 0.4) : k;
      if (kx < 1) {
        const ft = from.t + (dodge ? 0 : ct - (c.attack?.skip ?? 0));
        const P2 = this.clipPose[7];
        const X2 = this.clipPos[7];
        at(from.clip, ft, P2, X2);
        X2.z -= from.clip.travel(ft);
        for (let i = 0; i < P.length; i++) P[i].copy(P2[i].slerp(P[i], k));
        X.set(lerp(X2.x, X.x, kx), lerp(X2.y, X.y, k), lerp(X2.z, X.z, kx));
      } else this.punchFrom = null;
    }
    const bones = this.clipBones;
    for (let k = 0; k < bones.length; k++) bones[k].quaternion.slerp(P[k], w);
    if (this.model) this.model.position.lerp(X, w);
    if (c.attack?.dodge && this.model) {
      // Over the shoulder, not through the ground: the knight is built a
      // little differently from the filmed body, so lift him where his
      // head, shoulders or back would go into it.
      this.model.updateMatrixWorld(true);
      let low = 9;
      for (const n of ['Head', 'neck', 'Spine02', 'Spine', 'Hips', 'LeftArm', 'RightArm']) {
        const b = this.joints.get(n)?.bone;
        if (b) low = Math.min(low, this.cPos(b, _tuckC).y);
      }
      this.model.position.y += Math.max(0, 0.13 - low) * w;
    }
    // The wrist's own turn differs from swing to swing: eased from the last one's.
    const wants = (this.swordInHand && c.attack?.wristRoll) || 0;
    if (c.t < 0.02 && this.wristSerial !== c.serial) {
      this.wristSerial = c.serial;
      this.wristFrom = this.punchFrom ? this.wristNow : wants;
    }
    const roll = lerp(this.wristFrom, wants, smooth01(c.t / 0.15));
    this.wristNow = roll;
    const hand = this.joints.get('RightHand')?.bone;
    if (roll && hand) {
      // Turn the hand about the forearm (its own position is along it, in the forearm's space).
      _rollQ.setFromAxisAngle(_rollAxis.copy(hand.position).normalize(), THREE.MathUtils.degToRad(roll) * w);
      hand.quaternion.premultiply(_rollQ);
    }
  }

  /** Struck down: Mixamo's fall, whole body, eased in from whatever he was doing. */
  private applyDeathClip() {
    const clip = this.mocap?.clips.get('death');
    if (!clip) return;
    const w = smooth01(this.dying / 0.2);
    const P = this.clipPose[6];
    const X = this.clipPos[6];
    // Held on the last frame (sampling past it would wrap to the first, standing).
    clip.sample(Math.min(this.dying / clip.duration, (clip.frames - 1) / clip.frames), P, X);
    const bones = this.clipBones;
    for (let k = 0; k < bones.length; k++) bones[k].quaternion.slerp(P[k], w);
    if (this.model) this.model.position.lerp(X, w);
  }

  /** Seconds since he was struck down. */
  get fallen() {
    return this.dying;
  }

  /** Whether a fall clip loaded (else the player tips him over by hand). */
  get canDie() {
    return !!this.mocap?.clips.get('death');
  }

  /**
   * Empty-handed attacks: each wrist goes where the key puts it from its own
   * shoulder, the elbow bending the way the key says. The fist is held in
   * line with the forearm (a punch lands on a straight wrist), knuckles up
   * and palm in at the guard, turning palm down as the arm reaches out.
   */
  private applyFistArms() {
    const atk = this.atkNow;
    const w = atk.w;
    this.root.updateMatrixWorld(true);
    for (const side of ['Right', 'Left'] as const) {
      const arm = this.joints.get(`${side}Arm`)?.bone;
      const fore = this.joints.get(`${side}ForeArm`)?.bone;
      const hand = this.joints.get(`${side}Hand`);
      const palm = this.palmN[side];
      if (!arm || !fore || !hand) continue;
      if (side === 'Right') this.setJoint('RightShoulder', null);
      this.root.updateMatrixWorld(true);
      const sh = this.cPos(arm, new THREE.Vector3());
      const wristNow = this.cPos(hand.bone, new THREE.Vector3());
      const off = side === 'Right' ? atk.wrist : atk.lWrist;
      const W = wristNow.clone().lerp(sh.clone().add(off), w);
      const curPole = this.cPos(fore, new THREE.Vector3()).sub(sh.clone().add(wristNow).multiplyScalar(0.5)).normalize();
      const pole = (side === 'Right' ? atk.elbow : atk.lElbow).clone().normalize().lerp(curPole, 1 - w).normalize();
      this.reachArm(side, W, pole);
      if (!palm) continue;
      // Straight wrist, then turned about the forearm's length.
      const before = hand.bone.quaternion.clone();
      hand.bone.quaternion.copy(hand.rest);
      hand.bone.updateMatrixWorld(true);
      const F = this.cPos(hand.bone, new THREE.Vector3()).sub(this.cPos(fore, new THREE.Vector3())).normalize();
      const n = palm.clone().applyQuaternion(this.cQuat(hand.bone, new THREE.Quaternion()));
      const reach = Math.min(1, Math.max(0, (W.distanceTo(sh) - 0.3) / 0.16));
      const want = new THREE.Vector3(side === 'Right' ? 1 : -1, 0, 0).lerp(new THREE.Vector3(0, -1, 0), reach);
      const flat = (v: THREE.Vector3) => v.clone().addScaledVector(F, -v.dot(F)).normalize();
      const a0 = flat(n), a1 = flat(want);
      const roll = Math.atan2(a0.clone().cross(a1).dot(F), a0.dot(a1));
      this.turnBone(hand.bone, new THREE.Quaternion().setFromAxisAngle(F, roll));
      hand.bone.quaternion.copy(before.slerp(hand.bone.quaternion, w));
      hand.bone.updateMatrixWorld(true);
    }
  }

  /**
   * Keep the wrist within what a wrist can do: it bends only a little
   * (about 30°) from how it holds the sword and hardly twists (about 20°). Turning the hand over is the
   * forearm's job (up to about 80°); anything beyond that is not done.
   */
  private limitWrist(side: 'Left' | 'Right', w: number) {
    const hj = this.joints.get(`${side}Hand`);
    const fj = this.joints.get(`${side}ForeArm`);
    const axis0 = this.foreInHand.get(side);
    if (!hj || !fj || !axis0) return;
    // Measured from the hand's ordinary grip, not from the open-hand bind pose.
    const N = side === 'Right' && this.gripD ? this.gripD : new THREE.Quaternion();
    const base = hj.rest.clone().multiply(N);
    const axis = axis0.clone().applyQuaternion(N.clone().invert());
    const D = base.clone().invert().multiply(hj.bone.quaternion);
    let tw = 2 * Math.atan2(D.x * axis.x + D.y * axis.y + D.z * axis.z, D.w);
    tw = Math.atan2(Math.sin(tw), Math.cos(tw));
    const twistQ = new THREE.Quaternion().setFromAxisAngle(axis, tw);
    const swingQ = D.clone().multiply(twistQ.clone().invert());
    if (swingQ.w < 0) swingQ.set(-swingQ.x, -swingQ.y, -swingQ.z, -swingQ.w);
    const swing = 2 * Math.acos(Math.min(1, swingQ.w));
    // Limits ease in with the swing, so the walking pose is untouched.
    const k = Math.min(1, w * 3);
    const maxSwing = lerp(Math.PI, 0.5, k);
    const maxTwist = lerp(Math.PI, 0.35, k);
    const maxPron = 1.4;
    const wristTw = Math.max(-maxTwist, Math.min(maxTwist, tw));
    const pron = Math.max(-maxPron, Math.min(maxPron, tw - wristTw));
    const keepTw = Math.max(-maxTwist, Math.min(maxTwist, tw - pron));
    if (swing > maxSwing) swingQ.slerp(new THREE.Quaternion(), 1 - maxSwing / swing);
    // Forearm turns the hand over about its own length.
    if (Math.abs(pron) > 1e-3) {
      const e = this.cPos(fj.bone, new THREE.Vector3());
      const a = this.cPos(hj.bone, new THREE.Vector3()).sub(e).normalize();
      this.turnBone(fj.bone, new THREE.Quaternion().setFromAxisAngle(a, pron));
    }
    hj.bone.quaternion.copy(base).multiply(swingQ).multiply(new THREE.Quaternion().setFromAxisAngle(axis, keepTw));
    hj.bone.updateMatrixWorld(true);
  }

  private lastSwordQ: THREE.Quaternion | null = null;
  private lastRoll = 0;
  /** The frame time of the pose being built (0 when posed for a still). */
  private poseDt = 0;

  /**
   * Point the blade along B the way a real arm does: the hand keeps its
   * ordinary grip, the forearm rolls (up to about 80°) to bring the blade
   * round, and the wrist bends only the last little way (at most about 40°).
   */
  private aimBlade(B: THREE.Vector3, w: number) {
    const hj = this.joints.get('RightHand');
    const fj = this.joints.get('RightForeArm');
    if (!hj || !fj) return;
    const k = Math.min(1, w * 3);
    hj.bone.quaternion.copy(hj.rest);
    if (this.gripD) hj.bone.quaternion.multiply(this.gripD);
    hj.bone.updateMatrixWorld(true);
    const blade = () => new THREE.Vector3(0, 1, 0).applyQuaternion(this.cQuat(this.grip, new THREE.Quaternion()));
    const e = this.cPos(fj.bone, new THREE.Vector3());
    const f = this.cPos(hj.bone, new THREE.Vector3()).sub(e).normalize();
    // Forearm roll: turn the blade about the forearm towards B.
    const b0 = blade();
    const p0 = b0.addScaledVector(f, -b0.dot(f));
    const p1 = B.clone().addScaledVector(f, -B.dot(f));
    {
      let roll = Math.atan2(f.dot(p0.clone().cross(p1)), p0.dot(p1));
      // Keep the roll continuous from frame to frame: take the turn nearest
      // the last one (never the long way round), and where the blade lies
      // almost along the forearm (the roll is ill-defined) keep the last one.
      const prev = this.lastRoll;
      roll = prev + Math.atan2(Math.sin(roll - prev), Math.cos(roll - prev));
      const sure = smooth01(Math.min(p0.length(), p1.length()) / 0.3);
      roll = lerp(prev, roll, sure);
      // A forearm turns about 90° each way, easing into its limit.
      roll = 1.6 * Math.tanh(roll / 1.6);
      // And no faster than a real one can (about 800°/s).
      if (this.poseDt > 0) {
        const step = 14 * this.poseDt;
        roll = prev + Math.max(-step, Math.min(step, roll - prev));
      }
      this.lastRoll = roll;
      this.turnBone(fj.bone, new THREE.Quaternion().setFromAxisAngle(f, roll));
    }
    // Wrist: the last little way.
    const b1 = blade();
    const ang = b1.angleTo(B);
    // About 40°: as far as a real wrist cocks, holding a sword up behind the head.
    const maxBend = lerp(Math.PI, 0.7, k);
    const bend = new THREE.Quaternion().setFromUnitVectors(b1, B.clone().normalize());
    if (ang > maxBend) bend.slerp(new THREE.Quaternion(), 1 - maxBend / ang);
    this.turnBone(hj.bone, bend);
  }

  /** A marker inside the sword fist, carried by the sword. */
  private fistMark = new THREE.Object3D();
  /** Each closed hand's palm direction, in its hand bone's space. */
  private palmN: { Left: THREE.Vector3 | null; Right: THREE.Vector3 | null } = { Left: null, Right: null };
  /** The body mesh: its morph target 0 closes the left hand into a fist. */
  private fistMesh: THREE.SkinnedMesh | null = null;
  /**
   * Where a held sword sits in the right hand, whether or not the sword is
   * there (it may be on his back): the arm code aims this, so it can reach
   * for the hilt on his back before the sword is in the hand.
   */
  private grip = new THREE.Object3D();

  /** The cutting part of the blade, in world space: from near the guard to the tip. */
  bladeSegment(a: THREE.Vector3, b: THREE.Vector3) {
    const atk = this.combat?.attack;
    if (atk?.strike) {
      // A punch: the striking fist, from the wrist to just past the knuckles.
      // A kick: the right foot, from the heel to the toes.
      const kick = atk.strike === 'Foot';
      const hand = this.joints.get(kick ? 'RightFoot' : `${atk.strike}Hand`)!.bone;
      const fore = this.joints.get(kick ? 'RightLeg' : `${atk.strike}ForeArm`)!.bone;
      hand.getWorldPosition(a);
      const d = a.clone().sub(fore.getWorldPosition(b)).normalize();
      b.copy(a).addScaledVector(d, 0.13);
      return;
    }
    this.sword.updateMatrixWorld(true);
    this.sword.localToWorld(a.set(0, GRIP_LEN / 2 + 0.06, 0));
    this.sword.localToWorld(b.set(0, GRIP_LEN / 2 + 0.018 + BLADE_LEN, 0));
  }

  /**
   * Put the grip through the middle of the closed fist: the curled glove is
   * one solid shape, and its middle (fingers and knuckles round the grip,
   * leaving out the wrist cuff) can sit off the curl's own bar, so the handle
   * showed along the side of the fist. Measured on the glove itself.
   */
  private centreInFist(mesh: THREE.SkinnedMesh, hand: THREE.Bone) {
    this.model!.updateMatrixWorld(true);
    const bi = mesh.skeleton.bones.indexOf(hand);
    const geo = mesh.geometry;
    const pos = geo.attributes.position;
    const si = geo.attributes.skinIndex;
    const sw = geo.attributes.skinWeight;
    const v = new THREE.Vector3();
    const fist = new THREE.Vector3(0, this.handAt, 0);
    const s = this.sword.getWorldScale(new THREE.Vector3()).x;
    let cx = 0;
    let cz = 0;
    let n = 0;
    for (let i = 0; i < pos.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === bi) w += sw.getComponent(i, k);
      if (w < 0.3) continue;
      mesh.getVertexPosition(i, v);
      v.applyMatrix4(mesh.matrixWorld);
      // In the sword's own frame (sword units), from the fist.
      this.sword.worldToLocal(v).sub(fist);
      // The fist's slice round the grip, within a fist's reach of its middle.
      if (Math.abs(v.y) * s > 0.035 || v.length() * s > 0.075) continue;
      cx += v.x;
      cz += v.z;
      n++;
    }
    if (n < 20) return;
    const shift = new THREE.Vector3(cx / n, 0, cz / n);
    // Never more than a couple of centimetres: this only trims the fit.
    const max = 0.03 / s;
    if (shift.length() > max) shift.setLength(max);
    const to = this.sword.localToWorld(shift.clone());
    hand.worldToLocal(to);
    this.sword.position.copy(to);
  }

  /**
   * The left hand is open (it rests, and closes on the grip only for a
   * two-handed swing); for a punch it closes into a fist. The fist is the
   * same curl as the sword hand's, kept as a morph target to blend in.
   */
  private makeLeftFist(mesh: THREE.SkinnedMesh) {
    const g = mesh.geometry;
    const pos = g.attributes.position as THREE.BufferAttribute;
    const nor = g.attributes.normal as THREE.BufferAttribute | undefined;
    // Per vertex (the attributes may be interleaved), before and after.
    const read = (at: THREE.BufferAttribute) => {
      const o = new Float32Array(at.count * 3);
      for (let i = 0; i < at.count; i++) { o[i * 3] = at.getX(i); o[i * 3 + 1] = at.getY(i); o[i * 3 + 2] = at.getZ(i); }
      return o;
    };
    const p0 = read(pos);
    const n0 = nor ? read(nor) : null;
    const fist = curlHand(mesh, 'LeftHand', 'LeftForeArm', 0.009);
    if (!fist) return;
    const delta = (at: THREE.BufferAttribute, before: Float32Array) => {
      const d = read(at);
      for (let i = 0; i < d.length; i++) d[i] -= before[i];
      for (let i = 0; i < at.count; i++) at.setXYZ(i, before[i * 3], before[i * 3 + 1], before[i * 3 + 2]);
      at.needsUpdate = true;
      return new THREE.BufferAttribute(d, 3);
    };
    g.morphAttributes.position = [delta(pos, p0)];
    if (nor && n0) g.morphAttributes.normal = [delta(nor, n0)];
    g.morphTargetsRelative = true;
    g.computeBoundingSphere();
    mesh.updateMorphTargets();
    mesh.morphTargetInfluences![0] = 0;
    this.palmN.Left = fist.palm;
    this.fistMesh = mesh;
  }

  private attachSword() {
    const handJ = this.joints.get('RightHand');
    const foreJ = this.joints.get('RightForeArm');
    let mesh: THREE.SkinnedMesh | null = null;
    this.model?.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh && !mesh) mesh = o as THREE.SkinnedMesh;
    });
    const grip = handJ && foreJ && mesh ? curlHand(mesh, 'RightHand', 'RightForeArm', GRIP_R * this.sword.scale.x) : null;
    if (grip) this.palmN.Right = grip.palm;
    if (mesh) this.makeLeftFist(mesh);
    if (!grip || !handJ) {
      this.root.add(this.sword);
      this.sword.position.set(-0.3, 0.9, 0.2);
      return;
    }
    // Sword axes in the hand bone's space: blade along the bar towards the
    // thumb, edges in line with the fingers.
    // The grip runs a little diagonally across the palm, as a real sword's
    // does (from the index knuckle to the heel of the hand): the blade tilts
    // towards the fingers' end, so it points down without the wrist bending.
    const y = grip.axis.clone();
    const tilt = new THREE.Quaternion().setFromAxisAngle(y.clone().cross(grip.along).normalize(), GRIP_DIAG);
    y.applyQuaternion(tilt);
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
    // The fist closes as high as it can: its index-finger side just under the
    // crossguard (measured from this gauntlet's own size, not a fixed guess).
    this.handAt = GUARD_UNDER - 0.004 - grip.wHi / s;
    this.handSpan = grip.wHi - grip.wLo + 0.006;
    this.sword.position.copy(grip.centre).addScaledVector(y, (-this.handAt * s) / boneScale);
    handJ.bone.add(this.sword);
    this.centreInFist(mesh!, handJ.bone);

    // Turn the wrist so that, standing, the bar across the palm points
    // forward, down and a little out. Rotations in setJoint act before the parents' own
    // motion, so convert the world turn into that frame.
    this.swordWrist.identity();
    this.applyPose(0, 0);
    this.root.updateMatrixWorld(true);
    const rootQ = this.root.getWorldQuaternion(new THREE.Quaternion());
    const handQ = handJ.bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(rootQ.clone().invert());
    const wNow = y.clone().applyQuaternion(handQ).normalize();
    // As a swordsman carries a long sword at rest: blade forward and down at
    // about 42°, angled a little out to the side (about 15°).
    const want = new THREE.Vector3(-0.19, -0.67, 0.72).normalize();
    // Most of the turn is the forearm rolling (about its own length), which
    // leaves the wrist straight; only what that can't reach is a bend, and
    // that one sideways, towards the little finger, as a hand holding a
    // sword tilts. (The shortest turn bent the hand in towards the thigh.)
    const F = this.cPos(handJ.bone, new THREE.Vector3()).sub(this.cPos(foreJ!.bone, new THREE.Vector3())).normalize();
    const flat = (v: THREE.Vector3) => v.clone().addScaledVector(F, -v.dot(F)).normalize();
    const a0 = flat(wNow), a1 = flat(want);
    const roll = Math.atan2(a0.clone().cross(a1).dot(F), a0.dot(a1));
    const rollQ = new THREE.Quaternion().setFromAxisAngle(F, roll);
    // A wrist tilts that way about 30° at most: the blade points down only
    // as far as that allows.
    const bendQ = new THREE.Quaternion().setFromUnitVectors(wNow.clone().applyQuaternion(rollQ), want);
    const full = 2 * Math.acos(Math.min(1, Math.abs(bendQ.w)));
    const MAX_BEND = (30 * Math.PI) / 180;
    if (full > MAX_BEND) bendQ.copy(new THREE.Quaternion().slerp(bendQ, MAX_BEND / full));
    this.wristBend = (full * 180) / Math.PI;
    const delta = bendQ.multiply(rollQ);
    const restQ = handJ.parentRest.clone().multiply(handJ.rest);
    const P = handQ.clone().multiply(restQ.clone().invert());
    this.swordWrist.copy(P.clone().invert().multiply(delta).multiply(P));
    this.applyPose(0, 0);

    // For attacks: where the fist sits on the grip, and where the wrist is
    // relative to it in the sword's own axes.
    this.grip.position.copy(this.sword.position);
    this.grip.quaternion.copy(this.sword.quaternion);
    this.grip.scale.copy(this.sword.scale);
    handJ.bone.add(this.grip);
    this.fistMark.position.set(0, this.handAt, 0);
    this.grip.add(this.fistMark);
    this.root.updateMatrixWorld(true);
    const fist = this.cPos(this.fistMark, new THREE.Vector3());
    const wrist = this.cPos(handJ.bone, new THREE.Vector3());
    const sq = this.cQuat(this.grip, new THREE.Quaternion());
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
export async function fetchAsGlb(url: string, onProgress?: (f: number) => void): Promise<ArrayBuffer> {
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
  if (!res.ok) throw new Error(`Model: HTTP ${res.status}`);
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
  if (res.headers.get('content-length') && text.length < total * 0.98) throw new Error(`Model: download cut short (${text.length} of ${total} bytes)`);
  const json = JSON.parse(text);
  const uri: string = json.buffers?.[0]?.uri ?? '';
  const comma = uri.indexOf(',');
  if (!uri.startsWith('data:') || comma < 0) throw new Error('Model: no embedded buffer');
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

  // How far the closed hand reaches along the bar, each side of its middle
  // (fingers and the thumb's root, not the wrist): the crossguard must sit
  // beyond the index-finger side, not inside it.
  let wHi = 0, wLo = 0;
  for (const i of idx) {
    p.fromBufferAttribute(pos, i).sub(wrist);
    if (p.dot(d) < u0 * 0.4) continue;
    const ww = p.dot(w) - wMid;
    wHi = Math.max(wHi, ww);
    wLo = Math.min(wLo, ww);
  }

  // The bar, from bind space into the hand bone's space.
  const inv = sk.boneInverses[hi];
  const centre = wrist.clone().addScaledVector(d, u0).addScaledVector(n, v0 + R).addScaledVector(w, wMid).applyMatrix4(inv);
  const rot = new THREE.Matrix3().setFromMatrix4(inv);
  return {
    centre,
    axis: w.clone().applyMatrix3(rot).normalize(),
    along: d.clone().applyMatrix3(rot).normalize(),
    palm: n.clone().applyMatrix3(rot).normalize(),
    wHi,
    wLo,
  };
}

/** How long drawing or sheathing the sword takes, seconds; and where in it the sword changes hands. */
const SHEATH_DUR = 0.65;
/**
 * Mixamo's great sword sheathe (onto the back), played as filmed, in clip
 * seconds: it runs to `end` and is over. The sword goes onto the back at
 * `swap`, before the blade would come through the knight's body (he is
 * broader than the mannequin the clip was made for); the hand finishes the
 * motion. It eases in from (and out to) the ordinary carry over the first
 * and last moments only.
 */
const CLIP_SHEATHE = { end: 0.7, swap: 0.2, fadeIn: 0.15, fadeOut: 0.12, dur: 0.7 };
// The sword changes place while the hand is low, near the carry, so it never
// turns in the hand: a sheathe puts it on his back as the hand starts up, and
// a draw puts it in the hand as the hand comes back down from the hilt.
const DRAW_SWAP = 0.88;
const SHEATHE_SWAP = 0.12;

/** A sword orientation with the blade along `b` (character space), edge kept level. */
function frameAlong(b: THREE.Vector3) {
  const B = b.clone().normalize();
  const X = new THREE.Vector3(0, 1, 0).cross(B);
  if (X.lengthSq() < 1e-4) X.set(1, 0, 0);
  X.normalize();
  const Z = new THREE.Vector3().crossVectors(X, B);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, B, Z));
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
  /** Arms copied from a filmed swing: wrist from the right shoulder, elbow directions. */
  arm: boolean;
  wrist: THREE.Vector3;
  elbow: THREE.Vector3;
  lElbow: THREE.Vector3;
  /** Empty-handed: the left wrist from the left shoulder. */
  lWrist: THREE.Vector3;
  unarmed: boolean;
}
function newAtkPose(): AtkPose {
  return {
    w: 0, two: 0, fist: new THREE.Vector3(), frame: new THREE.Quaternion(), yaw: 0, lean: 0, drop: 0,
    arm: false, wrist: new THREE.Vector3(), elbow: new THREE.Vector3(), lElbow: new THREE.Vector3(),
    lWrist: new THREE.Vector3(), unarmed: false,
  };
}
function copyAtkPose(a: AtkPose, b: AtkPose) {
  b.w = a.w;
  b.two = a.two;
  b.fist.copy(a.fist);
  b.frame.copy(a.frame);
  b.yaw = a.yaw;
  b.lean = a.lean;
  b.drop = a.drop;
  b.arm = a.arm;
  b.wrist.copy(a.wrist);
  b.elbow.copy(a.elbow);
  b.lElbow.copy(a.lElbow);
  b.lWrist.copy(a.lWrist);
  b.unarmed = a.unarmed;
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
