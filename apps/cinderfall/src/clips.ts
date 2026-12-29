import * as THREE from 'three';

// Motion-captured clips (from Mixamo, baked by tools/bake-mixamo.mjs) played
// on the knight's own skeleton.
//
// Fitting a clip to the knight: Mixamo's mannequin and the knight have the
// same joints but different proportions and a different rest pose (T-pose
// against A-pose). For each bone we take how much the clip turns it away from
// the mannequin's rest, and apply that same turn to the knight's bone, after
// first lining the knight's bone up with the mannequin's at rest. Then each
// bone's rotation is expressed in its parent's space, ready to set on the
// skeleton. That is done once per frame of each clip, when the game loads.

export interface MocapFile {
  fps: number;
  bones: string[];
  rest: { q: number[]; p: number[] };
  clips: Record<string, { frames: number; speed: number; q: number[]; hips: number[] }>;
}

/** The knight's joints, as the hero knows them. */
export interface RigJoint {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
  parentRest: THREE.Quaternion;
}

// The knight's spine is named differently from Mixamo's (and counts upward
// the other way): knight name -> Mixamo name.
const NAME: Record<string, string> = { Spine02: 'Spine', Spine01: 'Spine1', Spine: 'Spine2', neck: 'Neck' };
// Each knight bone, and the child it points at (to line up rest directions).
const CHILD: Record<string, string> = {
  Hips: 'Spine02', Spine02: 'Spine01', Spine01: 'Spine', Spine: 'neck', neck: 'Head',
  LeftShoulder: 'LeftArm', LeftArm: 'LeftForeArm', LeftForeArm: 'LeftHand',
  RightShoulder: 'RightArm', RightArm: 'RightForeArm', RightForeArm: 'RightHand',
  LeftUpLeg: 'LeftLeg', LeftLeg: 'LeftFoot', LeftFoot: 'LeftToeBase',
  RightUpLeg: 'RightLeg', RightLeg: 'RightFoot', RightFoot: 'RightToeBase',
};

export class Clip {
  constructor(
    readonly frames: number,
    readonly fps: number,
    /** Ground speed, metres per second on the knight (0 for an idle). */
    readonly speed: number,
    /** Per frame, per joint: local rotation (x, y, z, w). */
    private q: Float32Array,
    /** Per frame: the body's offset from rest, character space, metres. */
    private hips: Float32Array,
    private nj: number,
  ) {}

  get duration() {
    return this.frames / this.fps;
  }

  /**
   * How far forward (character z, metres) the body has travelled `t`
   * seconds in, from where it started: for an attack that carries the hero
   * on (a leap) and does not come back. One that ends where it began
   * travels nothing: it is played on the spot.
   */
  travel(t: number) {
    const h = this.hips;
    const last = (this.frames - 1) * 3 + 2;
    if (Math.abs(h[last] - h[2]) < 0.2) return 0;
    const f = Math.min(Math.max(t * this.fps, 0), this.frames - 1);
    const i = Math.floor(f);
    const j = Math.min(i + 1, this.frames - 1);
    return h[i * 3 + 2] + (h[j * 3 + 2] - h[i * 3 + 2]) * (f - i) - h[2];
  }

  /** The pose at `u` (0..1 through the loop), into `out` (one quaternion per joint) and `pos`. */
  sample(u: number, out: THREE.Quaternion[], pos: THREE.Vector3) {
    const f = (((u % 1) + 1) % 1) * this.frames;
    const i = Math.floor(f) % this.frames;
    const j = (i + 1) % this.frames;
    const t = f - Math.floor(f);
    const q = this.q;
    for (let k = 0; k < this.nj; k++) {
      const a = (i * this.nj + k) * 4;
      const b = (j * this.nj + k) * 4;
      out[k].set(q[a], q[a + 1], q[a + 2], q[a + 3]);
      _q.set(q[b], q[b + 1], q[b + 2], q[b + 3]);
      out[k].slerp(_q, t);
    }
    const h = this.hips;
    pos.set(h[i * 3], h[i * 3 + 1], h[i * 3 + 2]).lerp(_v.set(h[j * 3], h[j * 3 + 1], h[j * 3 + 2]), t);
  }
}
const UP = new THREE.Vector3(0, 1, 0);
const AHEAD = new THREE.Vector3(0, 0, 1);
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();

export class Mocap {
  /** The knight joints the clips drive, in parent-before-child order. */
  readonly names: string[] = [];
  readonly clips = new Map<string, Clip>();

  constructor(file: MocapFile, joints: Map<string, RigJoint>, root: THREE.Object3D) {
    const src = (n: string) => NAME[n] ?? n;
    const bi = (n: string) => file.bones.indexOf(src(n));
    // Knight joints Mixamo also has, parents first.
    const depth = (b: THREE.Object3D): number => (b.parent ? depth(b.parent) + 1 : 0);
    const names = [...joints.keys()].filter((n) => bi(n) >= 0);
    names.sort((a, b) => depth(joints.get(a)!.bone) - depth(joints.get(b)!.bone));
    this.names.push(...names);

    // The knight at rest, in character space. (Called before any pose is set.)
    root.updateMatrixWorld(true);
    const rootInv = root.getWorldQuaternion(new THREE.Quaternion()).invert();
    const R = new Map<string, THREE.Quaternion>();
    const P = new Map<string, THREE.Vector3>();
    for (const [n, j] of joints) {
      R.set(n, rootInv.clone().multiply(j.bone.getWorldQuaternion(new THREE.Quaternion())));
      P.set(n, root.worldToLocal(j.bone.getWorldPosition(new THREE.Vector3())));
    }
    // The nearest joint above each one.
    const parentJoint = new Map<string, string | null>();
    for (const n of names) {
      let a = joints.get(n)!.bone.parent;
      let found: string | null = null;
      while (a && !found) {
        for (const m of names) if (joints.get(m)!.bone === a) found = m;
        a = a.parent;
      }
      parentJoint.set(n, found);
    }

    // Mannequin at rest.
    const sq = (k: number) => new THREE.Quaternion().fromArray(file.rest.q, k * 4);
    const sp = (k: number) => new THREE.Vector3().fromArray(file.rest.p, k * 3);
    // Per joint: the turn that maps "mannequin bone turned" to "knight bone turned".
    const pre = new Map<string, THREE.Quaternion>();
    for (const n of names) {
      let Rt = R.get(n)!.clone();
      const c = CHILD[n];
      if (c && P.has(c) && bi(c) >= 0) {
        const dt = P.get(c)!.clone().sub(P.get(n)!).normalize();
        const ds = sp(bi(c)).sub(sp(bi(n))).normalize();
        Rt = new THREE.Quaternion().setFromUnitVectors(dt, ds).multiply(Rt);
      }
      // world = clipWorld · restSrc⁻¹ · Rt
      pre.set(n, sq(bi(n)).invert().multiply(Rt));
    }
    // Body size: the knight's hip height over the mannequin's (above the ankle).
    const scale =
      (P.get('Hips')!.y - P.get('LeftFoot')!.y) / (sp(bi('Hips')).y - sp(bi('LeftFoot')).y);

    const nb = file.bones.length;
    const nj = names.length;
    const W = names.map(() => new THREE.Quaternion());
    const pw = new THREE.Quaternion();
    const tmp = new THREE.Quaternion();
    // Mixamo's runner is light on his feet: his hips rock and his shoulders
    // swing far more than a man's in armour. Running, both are held: the
    // sideways rocking and the turning of hips and trunk are cut down to these
    // shares. (Every bone's turn here is its own, in the open, so the legs and
    // arms go on as filmed.)
    const HELD: Record<string, { rock: number; turn: number }> = {
      Hips: { rock: 0.22, turn: 0.8 }, Spine: { rock: 0.3, turn: 0.7 }, Spine1: { rock: 0.35, turn: 0.6 }, Spine2: { rock: 0.35, turn: 0.5 },
      LeftShoulder: { rock: 0.35, turn: 0.5 }, RightShoulder: { rock: 0.35, turn: 0.5 }, Neck: { rock: 0.5, turn: 0.7 },
    };
    const across = new THREE.Vector3();
    const fix = new THREE.Quaternion();
    const hold = (q: number[], at: number, of: number, to: { rock: number; turn: number }) => {
      // Which way his left is, by this bone.
      tmp.fromArray(q, at + of * 4).normalize().multiply(pw.copy(sq(of)).invert());
      across.set(1, 0, 0).applyQuaternion(tmp);
      const turn = Math.atan2(-across.z, across.x);
      const rock = Math.asin(Math.min(1, Math.max(-1, across.y)));
      // Undo the turn, level him, and turn him again: by as much as is left of each.
      fix.setFromAxisAngle(UP, turn * to.turn);
      fix.multiply(pw.setFromAxisAngle(AHEAD, rock * to.rock - rock)).multiply(pw.setFromAxisAngle(UP, -turn));
      return fix;
    };
    for (const [name, c] of Object.entries(file.clips)) {
      const q = new Float32Array(c.frames * nj * 4);
      const runs = /^(run|leftRun|rightRun|backRun)$/.test(name);
      for (let f = 0; f < c.frames; f++) {
        names.forEach((n, k) => {
          const j = joints.get(n)!;
          W[k].fromArray(c.q, (f * nb + bi(n)) * 4).normalize();
          const held = runs ? HELD[src(n)] : undefined;
          if (held) {
            // The shoulders go with the chest.
            const of = /Shoulder/.test(n) ? file.bones.indexOf('Spine2') : bi(n);
            W[k].premultiply(hold(c.q, f * nb * 4, of, held));
          }
          W[k].multiply(pre.get(n)!);
          // The parent's rotation now: its joint's, carried to the bone's own parent.
          const p = parentJoint.get(n);
          if (p) {
            const kp = names.indexOf(p);
            pw.copy(W[kp]).multiply(tmp.copy(R.get(p)!).invert()).multiply(j.parentRest);
          } else pw.copy(j.parentRest);
          tmp.copy(pw).invert().multiply(W[k]).normalize();
          tmp.toArray(q, (f * nj + k) * 4);
        });
      }
      const hips = new Float32Array(c.hips.length);
      for (let i = 0; i < hips.length; i++) hips[i] = c.hips[i] * scale;
      this.clips.set(name, new Clip(c.frames, file.fps, c.speed * scale, q, hips, nj));
    }
  }
}

/** Walking and running speeds, metres per second: sheathed, and with the sword drawn (a heavier gait). */
export const GAIT = {
  plain: { walk: 2.05, run: 4.8 },
  sword: { walk: 1.95, run: 4.2 },
};
