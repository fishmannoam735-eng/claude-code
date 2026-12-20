import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildSword, HAND_AT } from './sword';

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
   * speed in m/s; `run` 0..1 blends walk into run.
   * Character faces +z, so a leg swinging forward rotates by -x.
   */
  private applyPose(speed: number, dt: number) {
    const moving = Math.min(speed / 1.6, 1);
    const run = Math.min(Math.max((speed - 2.2) / 2.8, 0), 1);
    const cadence = 1.6 + run * 1.1; // strides per second
    this.phase += dt * cadence * Math.PI * 2 * (moving > 0.02 ? 1 : 0);
    this.time += dt;
    const p = this.phase;
    const breathe = Math.sin(this.time * 1.6) * (1 - moving);

    const stride = (0.45 + run * 0.35) * moving;
    const knee = (0.55 + run * 0.6) * moving;
    const armSwing = (0.35 + run * 0.45) * moving;

    // Legs: thigh swings, knee bends on the forward swing and while pushing off.
    for (const [side, off] of [
      ['Left', 0],
      ['Right', Math.PI],
    ] as const) {
      const ph = p + off;
      const thigh = Math.sin(ph) * stride - run * 0.15 * moving;
      this.setJoint(`${side}UpLeg`, this.qx(-thigh));
      const bend = Math.max(0, Math.sin(ph + 1.2)) * knee + 0.04;
      this.setJoint(`${side}Leg`, this.qx(bend));
      this.setJoint(`${side}Foot`, this.qx(-bend * 0.35 + Math.max(0, -Math.sin(ph)) * 0.2 * moving));
    }

    // Arms swing opposite the legs; the sword arm swings less.
    for (const [side, off, k] of [
      ['Left', Math.PI, 1],
      ['Right', 0, 0.45],
    ] as const) {
      const sw = Math.sin(p + off) * armSwing * k;
      this.setJoint(`${side}Arm`, this.qx(-sw, 0, (side === 'Left' ? 1 : -1) * breathe * 0.02));
      const elbow = 0.18 + run * 0.7 * moving + (side === 'Right' ? 0.25 : 0);
      this.setJoint(`${side}ForeArm`, this.qx(-elbow));
    }

    // Body: lean into a run, twist against the stride, breathe when still.
    const lean = run * 0.09 * moving + moving * 0.015;
    const twist = Math.sin(p) * 0.08 * moving;
    this.setJoint('Hips', this.qx(0, -twist * 0.6, 0));
    this.setJoint('Spine', this.qx(lean * 0.5 + breathe * 0.015, twist, 0));
    this.setJoint('Spine01', this.qx(lean * 0.3 + breathe * 0.01, twist * 0.5, 0));
    this.setJoint('Spine02', this.qx(lean * 0.2, 0, 0));
    this.setJoint('neck', this.qx(-lean * 0.6, -twist * 0.8, 0));
    this.setJoint('Head', this.qx(-lean * 0.3 + Math.sin(this.time * 0.4) * 0.02 * (1 - moving), 0, 0));

    // Hips bob twice per stride.
    if (this.model) {
      const bob = Math.abs(Math.sin(p)) * (0.035 + run * 0.05) * moving;
      this.model.position.y = -bob * 0.6 + breathe * 0.004 - run * 0.04 * moving;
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
    hand.attach(this.sword);
  }

  update(dt: number, speed: number) {
    if (!this.ready) return;
    this.applyPose(speed, dt);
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
