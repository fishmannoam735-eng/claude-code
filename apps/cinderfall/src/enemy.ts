import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneRig } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { fetchModel } from './unpack';
import { heightAt } from './terrain';
import { colliders } from './collision';
import { BITE, DRAG, swingPace } from './combat';
import { STREAKS, type Flesh, type Streak } from './fx';
import { armsMats, Cape, crown, REACH, tallShield, weapon, type Weapon } from './arms';

// The enemies: four Mixamo characters. The clips are the Paladin's, played on
// him as they are and turned to fit each of the other three as they load; all
// are armed and driven in their own ways. Each stands guard, comes for the hero once he sees him, swings
// with a wind-up you can read, flinches when struck, and falls.

/**
 * Their attacks: when the blade is live (seconds into the clip), what it
 * costs the hero, from how near to how far it is worth starting (metres),
 * and how soon he takes the chance (per second; many: at once).
 */
const SWINGS = {
  // A quick cut, close in, after half a second's wind-up.
  slash: { hits: [[0.53, 0.8]], damage: 18, from: 0, reach: 1.9, eager: 99 },
  // The same from the other side, slower to come.
  cut: { hits: [[0.72, 0.95]], damage: 18, from: 0, reach: 1.9, eager: 99 },
  // A lunge of two metres with two cuts (from 2 to 3 m out; further and the first cut falls short), forehand then backhand: the one to
  // roll through (or back away from).
  attack: { hits: [[0.7, 0.95], [1.3, 1.5]], damage: 24, from: 2.0, reach: 3.0, eager: 4 },
  // Three cuts, each a step further on.
  combo: { hits: [[0.55, 0.78], [1.1, 1.32], [2.28, 2.5]], damage: 22, from: 0, reach: 2.4, eager: 99 },
  // A turn on his heel into a chop that brings him to one knee.
  spin: { hits: [[1.2, 1.45]], damage: 34, from: 0, reach: 2.4, eager: 99 },
  // A run and a leap from well out of reach.
  leap: { hits: [[1.0, 1.25]], damage: 36, from: 3.0, reach: 4.6, eager: 2.2 },
  // A low cut rising from the ground.
  rise: { hits: [[0.45, 0.7]], damage: 17, from: 0, reach: 1.9, eager: 99, low: true },
  // A quick dash of nearly three metres into one cut across.
  dash: { hits: [[0.42, 0.64]], damage: 20, from: 2.2, reach: 3.7, eager: 3 },
  // Short and fast, over the shield.
  thrust: { hits: [[0.36, 0.56]], damage: 15, from: 0, reach: 1.9, eager: 99 },
  // The boot: little harm, but it knocks the breath out of him.
  kick: { hits: [[0.45, 0.62]], damage: 8, from: 0, reach: 1.7, eager: 99, foot: true, low: true },
  // Sword raised high, then driven into the ground: fire runs out all round.
  quake: { hits: [[1.68, 1.74]], damage: 30, from: 0, reach: 4.2, eager: 99, area: true },
} satisfies Record<string, Move>;
interface Move {
  hits: [number, number][];
  damage: number;
  from: number;
  reach: number;
  eager: number;
  foot?: boolean;
  /** Down by the legs: a jump clears it. */
  low?: boolean;
  area?: boolean;
}
type Swing = keyof typeof SWINGS;

/**
 * How the boss carries herself to the hero in a wind-up: from when to when in
 * the clip, once for each cut, and how fast at most (metres a second). In the
 * leap that is while she is in the air, in `dash` and `attack` a long slide,
 * blade trailing; for the rest a stride or two. She makes for where he will
 * be, and is committed a moment before the blow: walking or running does not
 * take him out of it, a roll at the right time does.
 */
const GLIDES: Partial<Record<Swing, [number, number, number][]>> = {
  slash: [[0.12, 0.57, 7]],
  cut: [[0.25, 0.77, 7]],
  rise: [[0.1, 0.53, 7]],
  spin: [[0.55, 1.33, 6.5]],
  kick: [[0.08, 0.47, 7]],
  dash: [[0.08, 0.53, 11]],
  attack: [[0.2, 0.74, 11]],
  leap: [[0.42, 1.14, 10]],
};
/** The ones for closing a long way: these she draws out rather than fall short. */
const FAR = new Set<Swing>(['dash', 'attack', 'leap']);
/** From where her blade meets him, centre to centre. */
const STRIKE = 1.68;
/** She stops following him this long before the blow (seconds). */
const COMMIT = 0.16;
/** Her wind-ups are drawn out by this much, to be seen coming. */
const WIND_UP = 0.85;
/** Between one slash and the next, on her feet and watching him: at least this long, and up to so much more (seconds). */
const PAUSE = [0.42, 0.3];
/** Stopped in the middle of it by a blow or a parry, she needs this long before she begins again. */
const REGAIN = 1.8;

/** What sets one kind of enemy apart from another. */
export interface Kind {
  name: string;
  hp: number;
  /** Embers he leaves. */
  embers: number;
  /** His attacks, one or several on end, and how often he picks each. */
  strings: [Swing[], number][];
  /** More of them once he burns. */
  roused?: [Swing[], number][];
  /** Instead of strings: single moves, how fond of each, and from how near to how far (metres). */
  moves?: { s: Swing; fond: number; near: number; far: number; roused?: boolean }[];
  /**
   * How she puts them together: two or three blows, a pause after every one,
   * the last a great one, then a rest. A move he is out of reach of gives way
   * to one that gets to him.
   */
  combos?: { s: Swing[]; roused?: boolean }[];
  /** How readily he raises his shield between attacks (0: never). */
  wary: number;
  /** What his blows cost against the figures above. */
  might: number;
  /** Rest between attacks, seconds: at least, and up to so much more. */
  rest: [number, number];
  /** Notices the hero this close, and gives up this far from his post (metres). */
  see: number;
  leash: number;
  scale: number;
  /** The file of his body, if not the Paladin's own; and the size of his head and hands on it. */
  body?: string;
  head?: number;
  hands?: number;
  tint: number;
  /** What comes out of him when he is cut, and the streak his weapon leaves. */
  flesh: Flesh;
  streak: Streak;
  /** How far his colours are lifted against the low sun. */
  lift?: number;
  /** How he carries himself between blows: staggering, behind his shield, or slowly. */
  gait?: 'lurch' | 'shielded' | 'heavy';
  helmet: boolean;
  shield: boolean;
  /** What he carries, if not the model's own sword and shield. */
  weapon?: Weapon;
  tall?: boolean;
  /** How many blows, close together, make him reel before he stands his ground and answers. */
  nerve: number;
  /** How much harm, near together, it takes to make him flinch (0: any). */
  poise: number;
  /** Bearing: `burn` lights the cracks in his armour, and he rises again harder at half his health. */
  boss?: boolean;
}

export const KINDS = {
  soldier: {
    name: 'Ashen Soldier', hp: 95, embers: 40, might: 0.82, wary: 0,
    strings: [[['slash'], 2], [['cut'], 2], [['rise'], 2], [['slash', 'cut'], 2], [['rise', 'slash'], 2], [['dash'], 2], [['dash', 'cut'], 2]],
    rest: [1.2, 1.2],
    see: 9, leash: 22, scale: 1, body: 'soldier', hands: 0.62, lift: 0.95, tint: 0xd2c8b8, flesh: 'ash', streak: STREAKS.sword, gait: 'lurch', helmet: false, shield: false, weapon: 'sword', nerve: 2, poise: 0,
  },
  guard: {
    name: 'Ash Guard', hp: 130, embers: 80, might: 0.96, wary: 0.75,
    strings: [[['slash'], 2], [['thrust'], 2], [['thrust', 'cut'], 2], [['kick', 'slash'], 2], [['slash', 'rise'], 1], [['thrust', 'thrust', 'cut'], 1], [['attack'], 3], [['dash', 'slash'], 2]],
    rest: [1.05, 1.0],
    see: 9, leash: 24, scale: 1, body: 'guard', head: 0.76, hands: 0.8, lift: 1.15, tint: 0xb9b6b2, flesh: 'blood', streak: STREAKS.mace, gait: 'shielded', helmet: true, shield: true, weapon: 'mace', tall: true, nerve: 2, poise: 0,
  },
  paladin: {
    name: 'Fallen Paladin', hp: 185, embers: 220, might: 1.08, wary: 0.5,
    strings: [[['slash', 'cut'], 2], [['thrust', 'thrust', 'rise'], 2], [['kick', 'cut'], 2], [['slash', 'cut', 'spin'], 1], [['rise', 'slash'], 2], [['attack'], 2], [['dash', 'rise'], 2], [['leap'], 1]],
    rest: [0.9, 1.0],
    see: 10, leash: 26, scale: 1.08, tint: 0xffffff, flesh: 'blood', streak: STREAKS.steel, helmet: true, shield: true, nerve: 1, poise: 0,
  },
  boss: {
    name: 'Nightshade, the Cinder Queen', hp: 560, embers: 1500, might: 0.82, wary: 0,
    strings: [],
    moves: [
      { s: 'slash', fond: 1, near: 0, far: 4.2 }, { s: 'cut', fond: 1, near: 0, far: 4.6 }, { s: 'rise', fond: 1, near: 0, far: 4.2 },
      { s: 'spin', fond: 2, near: 0, far: 5 }, { s: 'kick', fond: 0.5, near: 0, far: 3.4 },
      { s: 'dash', fond: 2, near: 3, far: 8 }, { s: 'attack', fond: 2.4, near: 3.8, far: 11 }, { s: 'leap', fond: 2.6, near: 3.4, far: 13 },
      { s: 'quake', fond: 2.2, near: 0, far: 3.6 },
    ],
    combos: [
      // Begun close in.
      { s: ['slash', 'spin'] }, { s: ['rise', 'cut', 'spin'] }, { s: ['cut', 'rise', 'quake'] }, { s: ['kick', 'spin'] }, { s: ['spin', 'quake'] },
      // Begun from a way off.
      { s: ['leap', 'spin'] }, { s: ['leap', 'cut', 'quake'] }, { s: ['attack', 'spin'] }, { s: ['attack', 'rise', 'spin'] }, { s: ['dash', 'cut', 'spin'] }, { s: ['dash', 'quake'] },
      // Burning.
      { s: ['spin', 'leap', 'quake'], roused: true }, { s: ['leap', 'spin', 'quake'], roused: true }, { s: ['slash', 'spin', 'leap'], roused: true }, { s: ['attack', 'spin', 'quake'], roused: true },
    ],
    rest: [2.5, 0.8],
    see: 0, leash: 999, scale: 1.42, body: 'boss', gait: 'heavy', lift: 1.7, tint: 0xb8a89c, flesh: 'cinder', streak: STREAKS.fire, helmet: true, shield: false, weapon: 'greatsword', nerve: 0, poise: 78, boss: true,
  },
} satisfies Record<string, Kind>;

/** Drawn and moved within this of the hero (metres). */
const SHOW = 48;
const RADIUS = 0.4;
const WALK = 1.41; // the clips' own ground speeds, so the feet do not slide
const RUN = 3.86;
/** After a parry: how long he reels (seconds), and how much harder the first blow lands. */
const OPEN_FOR = 1.7;
const RIPOSTE = { boss: 2.5, others: 1.8 };
const SHOVE_DECAY = 7;
/** When, getting up for the second half of the fight, the fire bursts out of him (seconds into the clip). */
const BURST_AT = 1.05;
/** Centre to centre, he and the hero never come closer: shield and shoulders do not pass into each other. */
export const BODY_GAP = 1.0;

/** The steps, and the pace each clip was made for (metres a second). */
const LOOPS = { walk: WALK, back: 1.14, left: 1.05, right: 1.18, run: RUN };
/** How fast one move gives way to the next: the share of the body it takes over per second. */
const FADE = 7;

type State = 'guard' | 'chase' | 'swing' | 'stagger' | 'dead' | 'return' | 'rouse';

/** What he needs to know of the hero each frame. */
export interface Target {
  pos: THREE.Vector3;
  /** How he is walking or running (x, z; metres a second). */
  vel?: THREE.Vector2;
  alive: boolean;
}

/** The model, loaded once and copied for each enemy. */
export class EnemyModel {
  travel: Record<string, { fps: number; xz: number[] }> = {};
  blade = { base: new THREE.Vector3(), tip: new THREE.Vector3(), bone: '' };
  /** Where things sit: a weapon in his fist, a shield on his arm, a crown on his head (each in that bone's space, for things in metres). */
  sits: Record<'grip' | 'shield' | 'crown', { bone: string; at: THREE.Matrix4; size: THREE.Vector3 } | null> = { grip: null, shield: null, crown: null };

  /** From the Paladin's back (centimetres, his way round) to this body's. */
  back = new THREE.Matrix4();

  private constructor(
    readonly scene: THREE.Object3D,
    readonly animations: THREE.AnimationClip[],
  ) {}

  /** One for each kind; whoever's own body does not come wears the Paladin's. */
  static async all(url: (name: string) => string) {
    const base = await EnemyModel.load(url('enemy'));
    const each = Object.entries(KINDS).map(async ([type, k]: [string, Kind]) => {
      const m = k.body ? await EnemyModel.body(base, url(k.body)).catch((e) => (console.warn(`No body for the ${type}.`, e), base)) : base;
      return [type, m] as const;
    });
    return Object.fromEntries(await Promise.all(each)) as Record<keyof typeof KINDS, EnemyModel>;
  }

  static async load(url: string) {
    const glb = await fetchModel(url);
    const gltf = await new GLTFLoader().parseAsync(glb, '');
    const m = new EnemyModel(gltf.scene, gltf.animations);
    gltf.scene.traverse((o) => {
      if (o.userData?.travel) m.travel = o.userData.travel;
    });
    m.findParts();
    m.findBlade();
    m.findSits();
    return m;
  }

  /**
   * Another body, for the same clips. Every rig here has the same joints but
   * its own proportions and its own idea of which way each joint points, so
   * each turn is taken as the change it makes to the T-pose, and that change
   * is made to the other body's T-pose.
   */
  static async body(base: EnemyModel, url: string) {
    const gltf = await new GLTFLoader().parseAsync(await fetchModel(url), '');
    const to = gltf.scene;
    const from = base.scene;
    from.updateMatrixWorld(true);
    to.updateMatrixWorld(true);
    const bone = (o: THREE.Object3D, n: string) => o.getObjectByName(n)!;
    const turn = (o: THREE.Object3D) => o.getWorldQuaternion(new THREE.Quaternion());
    // As long in the leg as the Paladin, so that his steps fit the ground.
    const height = (o: THREE.Object3D) => bone(o, 'mixamorigHips').getWorldPosition(new THREE.Vector3()).y;
    const fit = height(from) / height(to);
    to.scale.multiplyScalar(fit);
    // The joints that hold sword and shield, where this body has its palm and forearm.
    for (const [joint, on, next] of [
      [base.blade.bone, 'mixamorigRightHand', 'mixamorigRightHandIndex1'],
      ['mixamorigShield_joint', 'mixamorigLeftForeArm', 'mixamorigLeftHand'],
    ]) {
      const j = bone(from, joint);
      const [a, b] = [bone(from, on), bone(to, on)];
      const spin = turn(b).invert().multiply(turn(a));
      const n = new THREE.Bone();
      n.name = joint;
      n.position.copy(j.position).applyQuaternion(spin).multiplyScalar(bone(to, next).position.length() / bone(from, next).position.length());
      n.quaternion.copy(spin).multiply(j.quaternion);
      b.add(n);
    }
    to.updateMatrixWorld(true);
    const clips = base.animations.map((c) => {
      const clip = c.clone();
      clip.tracks = clip.tracks.filter((t) => {
        const [name, what] = t.name.split('.');
        const a = from.getObjectByName(name);
        const b = to.getObjectByName(name);
        if (!a || !b) return false;
        if (what === 'position') {
          t.values = t.values.map((v) => v / fit);
          return true;
        }
        const before = turn(b.parent!).invert().multiply(turn(a.parent!));
        const after = turn(a).invert().multiply(turn(b));
        const q = new THREE.Quaternion();
        for (let i = 0; i < t.values.length; i += 4) q.fromArray(t.values, i).premultiply(before).multiply(after).toArray(t.values, i);
        return true;
      });
      return clip;
    });
    const m = new EnemyModel(to, clips);
    m.travel = base.travel;
    const small = new THREE.Matrix4().makeScale(1 / fit, 1 / fit, 1 / fit);
    m.blade = { bone: base.blade.bone, base: base.blade.base.clone().applyMatrix4(small), tip: base.blade.tip.clone().applyMatrix4(small) };
    for (const k of ['grip', 'shield'] as const) {
      const s = base.sits[k];
      if (s) m.sits[k] = { ...s, at: small.clone().multiply(s.at) };
    }
    const spine = 'mixamorigSpine2';
    m.back.makeRotationFromQuaternion(turn(bone(to, spine)).invert().multiply(turn(bone(from, spine)))).multiply(small);
    to.traverse((o) => ((o as THREE.Mesh).isMesh ? (o.userData.part = 'body') : 0));
    return m;
  }

  /**
   * Find his sword: its own small mesh, on a bone in his right hand
   * ("Sword_joint"). In that bone's space, the point furthest from it is the
   * blade's tip; the blade starts a hand's width out.
   */
  private findBlade() {
    const model = this.scene;
    model.updateMatrixWorld(true);
    let best = 0;
    let hand: THREE.Object3D | null = null;
    const v = new THREE.Vector3();
    model.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      const j = mesh.skeleton.bones.findIndex((b) => b.name.startsWith('mixamorigSword_joint'));
      if (j < 0) return;
      const bone = mesh.skeleton.bones[j];
      mesh.skeleton.update();
      const inv = bone.matrixWorld.clone().invert();
      const pos = mesh.geometry.attributes.position;
      const si = mesh.geometry.attributes.skinIndex;
      const sw = mesh.geometry.attributes.skinWeight;
      for (let i = 0; i < pos.count; i++) {
        let w = 0;
        for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === j) w += sw.getComponent(i, k);
        if (w < 0.9) continue;
        v.fromBufferAttribute(pos, i);
        mesh.applyBoneTransform(i, v);
        v.applyMatrix4(mesh.matrixWorld).applyMatrix4(inv);
        const d = v.length();
        if (d > best) {
          best = d;
          this.blade.tip.copy(v);
          this.blade.bone = bone.name;
          hand = bone;
        }
      }
    });
    if (!hand) return;
    const scale = (hand as THREE.Object3D).getWorldScale(new THREE.Vector3()).x;
    this.blade.base.copy(this.blade.tip).setLength(0.15 / scale);
  }

  /** Tell helmet, shield, sword and body apart by the bone that moves them (their names are mixed up in the file). */
  private findParts() {
    this.scene.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      const { skinIndex, skinWeight } = mesh.geometry.attributes;
      const seen = new Set<string>();
      for (let i = 0; i < skinIndex.count; i++)
        for (let k = 0; k < 4; k++) if (skinWeight.getComponent(i, k) > 0.5) seen.add(mesh.skeleton.bones[skinIndex.getComponent(i, k)].name.replace(/_\d+$/, ''));
      const only = (re: RegExp) => seen.size > 0 && [...seen].every((n) => re.test(n));
      mesh.userData.part = only(/Shield_joint/) ? 'shield' : only(/Sword_joint/) ? 'sword' : only(/Head$/) ? 'helmet' : 'body';
    });
  }

  /** The points of a part as they stand in a bone's space. */
  private points(part: string, boneName: string) {
    const out: THREE.Vector3[] = [];
    const bone = this.scene.getObjectByName(boneName);
    if (!bone) return { out, bone };
    const inv = bone.matrixWorld.clone().invert();
    this.scene.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh || mesh.userData.part !== part) return;
      for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
        const v = new THREE.Vector3().fromBufferAttribute(mesh.geometry.attributes.position, i);
        out.push(mesh.applyBoneTransform(i, v).applyMatrix4(mesh.matrixWorld).applyMatrix4(inv));
      }
    });
    return { out, bone };
  }

  /** Read off the model's own sword, shield and helmet where another would go. */
  private findSits() {
    const frame = (bone: THREE.Object3D, x: THREE.Vector3, y: THREE.Vector3, at: THREE.Vector3) => {
      const k = 1 / bone.getWorldScale(new THREE.Vector3()).x;
      return new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)).scale(new THREE.Vector3(k, k, k)).setPosition(at);
    };
    const sword = this.points('sword', this.blade.bone);
    if (sword.bone && sword.out.length) {
      const y = this.blade.tip.clone().normalize();
      // The crossguard: the point furthest out from the blade's own line.
      let wide = 0;
      let guard = 0;
      let low = 0;
      const x = new THREE.Vector3(1, 0, 0);
      const off = new THREE.Vector3();
      for (const p of sword.out) {
        const h = p.dot(y);
        off.copy(p).addScaledVector(y, -h);
        low = Math.min(low, h);
        if (off.length() > wide) {
          wide = off.length();
          guard = h;
          x.copy(off);
        }
      }
      const k = sword.bone.getWorldScale(new THREE.Vector3()).x;
      this.sits.grip = { bone: this.blade.bone, at: frame(sword.bone, x.normalize(), y, y.clone().multiplyScalar(guard - 0.1 / k)), size: new THREE.Vector3(wide, this.blade.tip.length() - low, 0).multiplyScalar(k) };
    }
    const box = (l: THREE.Vector3[]) => new THREE.Box3().setFromPoints(l);
    const shield = this.points('shield', 'mixamorigShield_joint');
    if (shield.bone && shield.out.length) {
      const b = box(shield.out);
      const s = b.getSize(new THREE.Vector3());
      const k = shield.bone.getWorldScale(new THREE.Vector3()).x;
      this.sits.shield = { bone: 'mixamorigShield_joint', at: frame(shield.bone, new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), b.getCenter(new THREE.Vector3())), size: s.multiplyScalar(k) };
    }
    const helmet = this.points('helmet', 'mixamorigHead');
    if (helmet.bone && helmet.out.length) {
      const b = box(helmet.out);
      const s = b.getSize(new THREE.Vector3());
      const k = helmet.bone.getWorldScale(new THREE.Vector3()).x;
      const c = b.getCenter(new THREE.Vector3());
      this.sits.crown = { bone: 'mixamorigHead', at: frame(helmet.bone, new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), c), size: s.multiplyScalar(k) };
    }
  }
}

/** Cracks of fire in the boss's armour, by how much he burns. */
function cinder(m: THREE.MeshStandardMaterial, burn: { value: number }, time: { value: number }, unit = 1) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uBurn = burn;
    sh.uniforms.uBurnT = time;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vBind;
        uniform float uBurn;
        uniform float uBurnT;
        float bh(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float bn(vec3 p) {
          vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(bh(i), bh(i + vec3(1,0,0)), f.x), mix(bh(i + vec3(0,1,0)), bh(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(bh(i + vec3(0,0,1)), bh(i + vec3(1,0,1)), f.x), mix(bh(i + vec3(0,1,1)), bh(i + vec3(1,1,1)), f.x), f.y), f.z);
        }`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        {
          vec3 vb = vBind * float(${unit});
          vec3 bp = vb * 0.17;
          float n = bn(bp) * 0.65 + bn(bp * 2.3) * 0.35;
          float off = abs(n - 0.5);
          float crack = 1.0 - smoothstep(0.0, 0.02 + 0.014 * uBurn, off);
          crack = crack * 0.8 + 0.13 * uBurn * (1.0 - smoothstep(0.0, 0.13, off));
          float where = smoothstep(0.62 - 0.5 * uBurn, 0.8 - 0.3 * uBurn, bn(vb * 0.035 + 7.0));
          float beat = 0.75 + 0.25 * sin(uBurnT * 2.6 + vb.y * 0.03);
          totalEmissiveRadiance += vec3(1.0, 0.24, 0.04) * crack * where * beat * (0.5 + 1.6 * uBurn);
        }`);
  };
  m.customProgramCacheKey = () => 'cinder' + unit;
}

export class Enemy {
  readonly root = new THREE.Group();
  readonly name: string;
  readonly kind: Kind;
  readonly radius: number;
  hp: number;
  readonly maxHp: number;
  /** Centre to centre, no nearer than this to the hero. */
  readonly gap: number;
  /** Seen the hero and fighting (for the health bar). */
  engaged = false;
  /** Dead for good: he is not at his post again when the others are. */
  gone = false;
  /** The boss's second half: faster, harder, and burning. */
  roused = false;
  /** Set for the one frame in which the fire bursts out of him. */
  erupted = false;
  private poiseLeft: number;
  private burn = { value: 0 };
  private burnT = { value: 0 };
  /** Where his blade was last frame (for the hit test), if it has been anywhere. */
  sweep: THREE.Vector3[] | null = null;
  /** Seconds since any of his fellows began an attack (they take turns). */
  turn = 99;
  /** Rises when struck, for a moment (the body flashes). */
  private flash = 0;
  private state: State = 'guard';
  private t = 0;
  private swing: Swing = 'slash';
  private staggerFor = 0.62;
  private flinches = 0;
  private sinceFlinch = 99;
  private armour = 0;
  private bite = 0;
  /** Which of the swing's cuts have landed. */
  private swingHit: boolean[] = [];
  private cooldown = 0;
  /** Staggered by a parry rather than a blow. */
  private broken = false;
  /** Being driven back (metres per second, world x/z). */
  private shove = new THREE.Vector2();
  private deadFor = 0;
  private hips: THREE.Object3D | null = null;
  facing = 0;
  readonly pos = new THREE.Vector3();
  private home = new THREE.Vector3();
  private homeFacing = 0;
  private mixer!: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  /** The one move he is in the middle of (an attack, a flinch, a fall), or none: then he stands or steps. */
  private current: THREE.AnimationAction | null = null;
  /** How much of him each move has at the moment. */
  private share = new Map<THREE.AnimationAction, number>();
  /** How fast he is going, in his own terms (metres a second: to his left, and forward). It eases, so his feet never change in a jump. */
  private pace = new THREE.Vector2();
  /** Where he is in his stride, 0..1. */
  private stride = 0;
  private running = false;
  /** The side he is circling to, and for how much longer. */
  private side = 0;
  private sideFor = 0;
  /** Shield up: for how much longer, and how far (0..1). */
  private guardFor = 0;
  private guard = 0;
  /** The attacks still to come in this string, and the last string he used. */
  private queue: Swing[] = [];
  private lastString: Swing[] | null = null;
  /** What he has made up his mind to do next, and how long he has been trying to get in range for it. */
  private plan: Swing[] | null = null;
  private planFor = 0;
  /** Holding the wind-up a moment longer than he should. */
  private held = false;
  /** Set when a blow has met his shield (read by the game for the sound). */
  blocked = false;
  private travelAt = new THREE.Vector2();
  private hand: THREE.Bone | null = null;
  /** Joints that hang loose on a dead man (spine, neck), and how the clips left them. */
  private loose: { bone: THREE.Object3D; was: THREE.Quaternion }[] = [];
  private slack = 0;
  /** The part of his weapon that cuts, in his hand's space. */
  private edge: { base: THREE.Vector3; tip: THREE.Vector3 };
  /** Hangs in the world, not on him: whoever puts him in the scene adds this too. */
  cape: Cape | null = null;
  private mats: THREE.MeshStandardMaterial[] = [];
  /** Feet put down so far, and swings and falls begun (for the sounds). */
  steps = 0;
  swings = 0;
  private stepAt = 0;
  /** Walking round something in his way: to which side (radians off his course), and for how much longer. */
  private round = 0;
  private roundFor = 0;
  private stuck = 0;

  constructor(
    private src: EnemyModel,
    readonly type: keyof typeof KINDS,
  ) {
    const k: Kind = (this.kind = KINDS[type]);
    this.edge = { base: src.blade.base.clone(), tip: src.blade.tip.clone() };
    this.name = k.name;
    this.hp = this.maxHp = k.hp;
    this.poiseLeft = k.poise;
    this.gap = BODY_GAP * (k.scale > 1.2 ? k.scale : 1);
    this.radius = 0.38 * k.scale;
    const model = cloneRig(src.scene);
    // One material each, so that one struck does not make them all flash.
    const mats = new Map<THREE.Material, THREE.MeshStandardMaterial>();
    model.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        const part = mesh.userData.part;
        if (part === 'shield') mesh.visible = k.shield && !k.tall;
        if (part === 'helmet') mesh.visible = k.helmet;
        if (part === 'sword') mesh.visible = !k.weapon;
        const was = mesh.material as THREE.MeshStandardMaterial;
        let m = mats.get(was);
        if (!m) {
          m = was.clone();
          m.metalness = 0.12;
          m.roughness = k.shield ? 0.55 : 0.75;
          // Lifted, or against the low sun they are black cut-outs.
          m.color = new THREE.Color(k.tint).multiplyScalar(k.lift ?? 4.6);
          m.emissive = new THREE.Color(0xff5a3a);
          m.emissiveIntensity = 0;
          if (k.boss) cinder(m, this.burn, this.burnT);
          mats.set(was, m);
          this.mats.push(m);
        }
        mesh.material = m;
      } else if (o.name === src.blade.bone) this.hand = o as THREE.Bone;
    });
    this.root.scale.setScalar(k.scale);
    this.root.add(model);
    if (k.head) model.getObjectByName('mixamorigHead')?.scale.setScalar(k.head);
    if (k.hands)
      for (const n of ['mixamorigLeftHand', 'mixamorigRightHand']) {
        model.getObjectByName(n)?.scale.setScalar(k.hands);
        // (What the fist holds keeps its size.)
        model.getObjectByName(n)?.getObjectByName(src.blade.bone)?.scale.setScalar(1 / k.hands);
      }
    this.dress(model);
    if (k.gait === 'lurch' || k.moves)
      for (const n of ['mixamorigSpine', 'mixamorigNeck']) {
        const bone = model.getObjectByName(n)!;
        this.loose.push({ bone, was: bone.quaternion.clone() });
      }
    this.mixer = new THREE.AnimationMixer(model);
    const add = (name: string, a: THREE.AnimationAction, share = 0) => {
      this.actions.set(name, a);
      this.share.set(a, share);
      a.setEffectiveWeight(share);
    };
    for (const clip of src.animations) {
      if (clip.name === 'idle' || clip.name in LOOPS) add(clip.name, this.mixer.clipAction(clip).play(), clip.name === 'idle' ? 1 : 0);
      else if (clip.name === 'block') {
        // Only from the waist up: the legs go on walking.
        const up = clip.clone();
        up.name = 'guard';
        up.tracks = up.tracks.filter((t) => /Spine|Neck|Head|Shoulder|Arm|Hand/.test(t.name));
        add('guard', this.mixer.clipAction(up).play());
      } else {
        // Twice over, so that one begun again fades in over itself.
        for (const n of [clip.name, clip.name + '+']) {
          const c = n === clip.name ? clip : clip.clone();
          const a = this.mixer.clipAction(c);
          a.setLoop(THREE.LoopOnce, 1);
          a.clampWhenFinished = true;
          add(n, a);
        }
      }
    }
    // Not all in step with one another.
    this.stride = Math.random();
    this.actions.get('idle')!.time = Math.random() * 7;
  }

  /** Put in his hands, and on him, what the model itself does not have. */
  private dress(model: THREE.Object3D) {
    const k: Kind = this.kind;
    const { grip, shield, crown: brow } = this.src.sits;
    const mats = armsMats(!!k.boss);
    const put = (what: THREE.Object3D, where: { bone: string; at: THREE.Matrix4 }, lift = 0, out = 0) => {
      where.at.clone().multiply(new THREE.Matrix4().makeTranslation(0, lift, out)).decompose(what.position, what.quaternion, what.scale);
      what.traverse((o) => (o.castShadow = o.receiveShadow = true));
      model.getObjectByName(where.bone)?.add(what);
    };
    if (k.weapon && grip) {
      put(weapon(k.weapon, mats), grip);
      const [from, to] = REACH[k.weapon];
      this.edge.base.set(0, from, 0).applyMatrix4(grip.at);
      this.edge.tip.set(0, to, 0).applyMatrix4(grip.at);
    }
    if (k.tall && shield) put(tallShield(mats), shield, -0.08, k.body ? 0.13 : 0.075);
    if (k.boss) {
      if (brow) put(crown(brow.size.x * 0.52, mats), brow, brow.size.y * 0.3);
      cinder(mats.iron, this.burn, this.burnT, 100);
      const spine = model.getObjectByName('mixamorigSpine2');
      if (spine) this.cape = new Cape(spine, (u) => new THREE.Vector3(u * 23, 15 - Math.abs(u) * 3, (k.body ? -10 : -15) + Math.abs(u) * 5).applyMatrix4(this.src.back), 1.2, 0.54);
    }
  }

  /** Stand guard at (x, z), looking along `facing`. */
  place(x: number, z: number, facing: number) {
    this.home.set(x, heightAt(x, z), z);
    this.homeFacing = facing;
    this.reset();
  }

  /** Back to his post, whole (the hero has died, or rested). */
  /** Dead since another day: not there at all. */
  bury() {
    this.gone = true;
    this.engaged = false;
    this.state = 'dead';
    this.hp = 0;
    this.deadFor = 99;
    this.root.visible = false;
    if (this.cape) this.cape.mesh.visible = false;
  }

  reset() {
    if (this.gone) return;
    this.pos.copy(this.home);
    this.facing = this.homeFacing;
    this.hp = this.maxHp;
    this.poiseLeft = this.kind.poise;
    this.roused = this.erupted = false;
    this.burn.value = this.kind.boss ? 0.12 : 0;
    this.sweep = null;
    this.flash = 0;
    this.state = 'guard';
    this.deadFor = 0;
    this.engaged = false;
    this.cooldown = 0;
    this.broken = false;
    this.shove.set(0, 0);
    this.root.visible = true;
    this.cape?.reset();
    this.current = null;
    this.queue.length = 0;
    this.plan = null;
    this.guardFor = this.guard = 0;
    this.pace.set(0, 0);
    this.running = false;
    this.stuck = this.roundFor = 0;
    this.left = this.hop = this.gliding = 0;
    this.combo = [];
    this.lastCombo = null;
    this.weary = false;
    this.blend(99);
    this.sync();
  }

  get size() {
    return this.kind.scale;
  }

  get alive() {
    return this.state !== 'dead';
  }

  /** The hero has come in at the gate: the boss rises to meet him. */
  wake() {
    if (this.state !== 'guard') return;
    this.state = 'chase';
    this.engaged = true;
    this.cooldown = 0.8;
  }

  /** How far off the ground his middle is, while he falls (metres). */
  get middle() {
    this.hips ??= this.root.getObjectByName('mixamorigHips') ?? this.root;
    return this.hips.getWorldPosition(_back).y - this.pos.y;
  }

  /** Cutting now, or as good as: the blade leaves its streak. */
  get cutting() {
    if (this.state !== 'swing' || this.kicking) return false;
    return SWINGS[this.swing].hits.some(([a, b]) => this.t > a - 0.06 && this.t < b + 0.04);
  }

  /** Lying dead, and about to be gone. */
  get going() {
    return this.state === 'dead' && this.deadFor > 10.2;
  }

  /** Lying dead long enough to be out of the way. */
  get still() {
    return this.state === 'dead' && this.deadFor > 9;
  }

  /** The vertical axis of his body (world), for the hero's hit tests. */
  axis(a: THREE.Vector3, b: THREE.Vector3) {
    a.copy(this.pos).y += 0.45;
    b.copy(this.pos).y += 1.6 * this.kind.scale;
  }

  /** His blade (world), hilt end to tip. */
  bladeSegment(a: THREE.Vector3, b: THREE.Vector3) {
    if (!this.hand) return false;
    this.hand.updateWorldMatrix(true, false);
    a.copy(this.edge.base).applyMatrix4(this.hand.matrixWorld);
    b.copy(this.edge.tip).applyMatrix4(this.hand.matrixWorld);
    return true;
  }

  /** In a swing, between wind-up and follow-through, and not yet landed. */
  get swingLive(): number {
    if ((SWINGS[this.swing] as Move).area) return 0;
    return this.liveCut() >= 0 ? Math.round(SWINGS[this.swing].damage * this.kind.might * (this.roused ? 1.15 : 1)) : 0;
  }

  /** How many cuts of this swing have begun (or are a moment away): the air is heard just before the blow. */
  get cuts(): number {
    return this.state === 'swing' ? SWINGS[this.swing].hits.filter(([a]) => this.t > a - 0.08).length : 0;
  }

  /** A kick, not a cut: no blade to meet, and it takes his breath. */
  get low() {
    return this.state === 'swing' && !!(SWINGS[this.swing] as Move).low;
  }

  get kicking() {
    return this.state === 'swing' && !!(SWINGS[this.swing] as Move).foot;
  }

  /** How many moves are left before she rests, and whether she is resting. */
  private left = 0;
  private weary = false;
  /** Carrying herself to him: how fast (metres a second), towards where, and how much higher than the clip a long leap goes. */
  gliding = 0;
  private glide = new THREE.Vector2();
  private aimAt = new THREE.Vector2();
  private hop = 0;
  private hopTop = 0;

  /** In the leap, and in it off the ground. */
  private get leaping() {
    return this.state === 'swing' && this.swing === 'leap';
  }
  get airborne() {
    return this.leaping && this.t > 0.5 && this.t < 1.2;
  }

  /** Sets her course for the cut to come. Returns the pace her clip should go at: slower, if there is far to go. */
  private steer(hero: Target, quick: number, dt: number) {
    this.gliding = 0;
    this.glide.set(0, 0);
    this.hop = 0;
    if (!this.kind.moves || this.state !== 'swing' || !this.current) return 1;
    const g = GLIDES[this.swing]?.find(([a, b]) => this.t >= a && this.t < b);
    if (!g) return 1;
    const [from, to, fastest] = g;
    const time = to - this.t;
    const far = FAR.has(this.swing) && from < 0.9;
    if (time > COMMIT || !this.aimAt.lengthSq()) {
      const ahead = (time + 0.05) / quick;
      const x = hero.pos.x + (hero.vel?.x ?? 0) * ahead;
      const z = hero.pos.z + (hero.vel?.y ?? 0) * ahead;
      const dx = x - this.pos.x;
      const dz = z - this.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      this.aimAt.set(x - (dx / d) * STRIKE, z - (dz / d) * STRIKE);
      if (d > 0.5) this.turnTo(Math.atan2(dx, dz), 8, dt);
    }
    // What the clip itself will do of that way.
    const own = new THREE.Vector2();
    const tr = this.src.travel[this.swing];
    if (tr) {
      const d = this.travelOf(tr, to).clone().sub(this.travelAt).multiplyScalar(this.kind.scale);
      const c = Math.cos(this.facing);
      const s = Math.sin(this.facing);
      own.set(d.x * c + d.y * s, -d.x * s + d.y * c);
    }
    const v = this.glide.set(this.aimAt.x - this.pos.x, this.aimAt.y - this.pos.z).sub(own);
    // (Nearer than she needs to be, she does not slip back.)
    if (!tr && v.x * Math.sin(this.facing) + v.y * Math.cos(this.facing) < 0) v.set(0, 0);
    if (this.leaping) {
      if (!this.hopTop) this.hopTop = THREE.MathUtils.clamp(v.length() * 0.16, 0.01, 0.95);
      this.hop = this.hopTop * Math.sin((Math.PI * (this.t - from)) / (to - from));
    }
    v.divideScalar(Math.max(time, 0.02));
    const pace = far ? THREE.MathUtils.clamp(fastest / (v.length() || 1), 0.5, 1) : 1;
    v.clampLength(0, fastest / pace);
    this.gliding = v.length() * pace * quick;
    return pace;
  }

  /** What is left of the combo she is in, and the last one she began. */
  private combo: Swing[] = [];
  private lastCombo: Swing[] | null = null;

  private reaches(s: Swing, dist: number) {
    const m = this.kind.moves!.find((x) => x.s === s);
    return !!m && dist >= m.near && dist <= m.far && (!m.roused || this.roused);
  }

  /** The next move, for how far off he is: the combo's own, or one that gets to him in its place. */
  private pickMove(dist: number): Swing | null {
    if (this.left <= 0) {
      const able = this.kind.combos!.filter((c) => c.s !== this.lastCombo && (!c.roused || this.roused) && this.reaches(c.s[0], dist));
      // (Burning, she favours the ones she has only then.)
      const c = able.flatMap((x) => (x.roused ? [x, x] : [x]));
      if (c.length) {
        const s = c[Math.floor(Math.random() * c.length)].s;
        this.lastCombo = s;
        this.combo = [...s];
      }
    }
    const next = this.combo[0];
    if (next && this.reaches(next, dist)) return next;
    let sum = 0;
    let pick: Swing | null = null;
    for (const m of this.kind.moves!) {
      if (!this.reaches(m.s, dist)) continue;
      const w = m.s === this.swing ? m.fond * 0.08 : m.fond;
      sum += w;
      if (Math.random() * sum < w) pick = m.s;
    }
    return pick;
  }

  /** On with the next of two or three. */
  private go(s: Swing) {
    if (this.left <= 0) this.left = this.combo.length || 2;
    this.combo.shift();
    this.left--;
    this.weary = false;
    this.startSwing(s);
  }

  /** Reaches further, straight ahead, than the blade's own path shows (metres). */
  get stretch() {
    return this.state !== 'swing' ? 0 : this.swing === 'kick' ? 0.3 : this.swing === 'thrust' ? 0.35 : 0;
  }

  /** How hard the fire that has just burst out of him burns, and how far. */
  get burst() {
    return this.state === 'swing' ? { damage: Math.round(SWINGS.quake.damage * this.kind.might), reach: SWINGS.quake.reach } : { damage: 14, reach: 4 };
  }

  /** His shield is between him and someone at `from`. */
  private covers(from: THREE.Vector3) {
    if (this.guard < 0.6 || this.state !== 'chase') return false;
    return Math.abs(angleDiff(Math.atan2(from.x - this.pos.x, from.z - this.pos.z), this.facing)) < 1.1;
  }

  private liveCut() {
    if (this.state !== 'swing') return -1;
    return SWINGS[this.swing].hits.findIndex(([a, b], i) => !this.swingHit[i] && this.t >= a && this.t <= b);
  }

  /** The cut met the hero. If it hurt him the whole swing is spent; if he rolled through it, a second cut can still land. */
  landed(hurt: boolean) {
    const i = this.liveCut();
    if (hurt) this.bite = BITE;
    if (hurt) this.swingHit.fill(true, 0, SWINGS[this.swing].hits.length);
    else if (i >= 0) this.swingHit[i] = true;
  }

  /**
   * Struck by the hero. A light blow makes him flinch unless he is mid-swing
   * (his weight is committed); a heavy one always does. Returns true if it
   * finished him.
   */
  hurt(damage: number, heavy: boolean, push = 0, from?: THREE.Vector3) {
    // While the fire is coming up in him nothing touches him.
    if (!this.alive || this.state === 'rouse') return false;
    const wasOpen = this.open;
    if (from && this.covers(from)) {
      if (push) {
        // Kicked: the shield is knocked wide, and he with it.
        this.parried();
        this.staggerFor = 1.15;
        this.engaged = true;
      } else {
        this.blocked = true;
        this.engaged = true;
        damage *= heavy ? 0.35 : 0.1;
        this.hp = Math.max(1, this.hp - damage);
        // A light blow glances off; a heavy one beats the shield down.
        this.guardFor = heavy ? 0 : Math.max(this.guardFor, 0.5);
        if (heavy) {
          this.state = 'stagger';
          this.t = 0;
          this.broken = false;
          this.staggerFor = 0.6;
          this.play('blocked');
        } else {
          this.play('blocked');
          this.cooldown = Math.min(this.cooldown, 0.5);
        }
        return false;
      }
    }
    // Thrown open by a parry: the first blow after it goes deep.
    if (this.open) damage *= this.kind.boss ? RIPOSTE.boss : RIPOSTE.others;
    if (push && from) {
      const dx = this.pos.x - from.x;
      const dz = this.pos.z - from.z;
      const d = Math.hypot(dx, dz) || 1;
      this.shove.set(dx / d, dz / d).multiplyScalar((push * SHOVE_DECAY) / this.kind.scale ** 3);
    }
    this.hp = Math.max(0, this.hp - damage);
    this.flash = 1;
    this.engaged = true;
    if (this.hp <= 0) {
      this.state = 'dead';
      this.t = 0;
      this.deadFor = 0;
      this.play('death');
      return true;
    }
    if (this.kind.boss) {
      if (!this.roused && this.hp <= this.maxHp / 2) {
        this.roused = true;
        this.state = 'rouse';
        this.left = 0;
        this.weary = false;
        this.t = 0;
        this.play('rouse');
        return false;
      }
      // Too big to be stopped by one blow: it takes several, near together
      // (or one while he is open).
      this.poiseLeft -= damage + (push ? 12 : 0);
      if (this.poiseLeft > 0 && !wasOpen) return false;
      this.poiseLeft = this.kind.poise * (this.roused ? 1.3 : 1);
      this.broken = false;
      this.state = 'stagger';
      this.t = 0;
      this.staggerFor = 0.95;
      this.left = 0;
      this.play('impact', 0.7);
      this.cooldown = Math.max(this.cooldown, 0.3);
      return false;
    }
    // Every blow tells: he reels, and a swing he was in is lost. But after
    // one or two flinches close together he shrugs off the next and carries on
    // (poise), so he cannot be kept reeling for ever.
    if (this.sinceFlinch > 3) this.flinches = 0;
    if (this.flinches >= this.kind.nerve && this.armour <= 0) {
      // Dug in: blows do not stop him for a moment, long enough to answer,
      // and he answers at once, or gets his shield up.
      this.flinches = 0;
      this.armour = 1.9;
      if (this.state === 'stagger') {
        this.state = 'chase';
        this.current = null;
      }
      this.cooldown = Math.min(this.cooldown, 0.1);
      if (this.kind.wary > Math.random()) this.guardFor = 1.1;
    }
    if (this.armour <= 0 || push) {
      this.flinches++;
      this.sinceFlinch = 0;
      this.state = 'stagger';
      this.t = 0;
      // A light blow rocks him briefly; a heavy one for the whole flinch.
      this.broken = false;
      this.staggerFor = push ? 0.85 : heavy ? 0.62 : 0.42;
      this.play('impact', push ? 0.8 : 1);
      this.cooldown = Math.max(this.cooldown, 0.6);
    }
    return false;
  }

  /** His blade knocked aside: he reels, wide open, for as long as it takes to answer. */
  parried() {
    if (!this.alive) return;
    this.state = 'stagger';
    this.t = 0;
    this.broken = true;
    this.staggerFor = OPEN_FOR;
    this.left = 0;
    this.play('impact', 0.4);
    this.cooldown = Math.max(this.cooldown, 0.6);
  }

  /** Reeling from a parry. */
  get open() {
    return this.state === 'stagger' && this.broken;
  }

  update(dt: number, hero: Target) {
    this.erupted = false;
    this.turn += dt;
    // Far off and at his post: nothing to do (nor to draw, through the haze).
    const far = Math.hypot(hero.pos.x - this.pos.x, hero.pos.z - this.pos.z);
    this.root.visible = far < SHOW && this.deadFor < 11;
    if (this.cape) this.cape.mesh.visible = this.root.visible;
    if (far > SHOW && this.state === 'guard') return;
    if (this.state === 'dead' && this.deadFor > 11) return;
    // Burning, everything he does is quicker.
    const quick = this.roused && this.state !== 'rouse' ? 1.16 : 1;
    dt *= quick;
    // Now and then he holds a wind-up a moment too long: a roll made at the
    // first sign of it comes too soon.
    if (this.held && this.state === 'swing' && this.t < SWINGS[this.swing].hits[0][0] - 0.18) dt *= 0.62;
    const windUp = this.kind.moves && this.state === 'swing' && this.t < SWINGS[this.swing].hits[0][0] ? WIND_UP : 1;
    // His blade has its weight, as the hero's has (the great one more).
    this.bite = Math.max(0, this.bite - dt);
    const cut = this.state === 'swing' && !this.kicking && !(SWINGS[this.swing] as Move).area;
    const heft = cut ? swingPace(this.t, SWINGS[this.swing].hits, this.kind.boss ? 0.52 : 0.6) * (this.bite > 0 ? DRAG : 1) : 1;
    dt *= windUp * heft;
    dt *= this.steer(hero, quick * windUp * heft, dt);
    this.t += dt;
    this.poiseLeft = Math.min(this.kind.poise, this.poiseLeft + dt * 9);
    this.burnT.value += dt;
    const heat = !this.kind.boss ? 0 : this.state === 'dead' ? 0 : this.roused ? 1 : 0.12;
    this.burn.value += (heat - this.burn.value) * Math.min(1, dt * 1.6);
    this.cooldown -= dt;
    this.sinceFlinch += dt;
    this.armour -= dt;
    this.flash = Math.max(0, this.flash - dt * 5);
    for (const m of this.mats) m.emissiveIntensity = this.flash * 0.035;

    const dx = hero.pos.x - this.pos.x;
    const dz = hero.pos.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const toHero = Math.atan2(dx, dz);
    const fromHome = Math.hypot(this.pos.x - this.home.x, this.pos.z - this.home.z);
    let ahead = 0;
    let aside = 0;

    switch (this.state) {
      case 'guard':
        this.turnTo(this.homeFacing, 2, dt);
        if (hero.alive && dist < this.kind.see) {
          this.state = 'chase';
          this.engaged = true;
        }
        break;
      case 'return':
        if (hero.alive && dist < this.kind.see * 0.75) {
          this.state = 'chase';
          break;
        }
        this.turnTo(Math.atan2(this.home.x - this.pos.x, this.home.z - this.pos.z), 5, dt);
        ahead = WALK;
        this.hp = Math.min(this.maxHp, this.hp + 15 * dt);
        if (fromHome < 0.4) {
          this.state = 'guard';
          this.engaged = false;
        }
        break;
      case 'chase': {
        if (!hero.alive || fromHome > this.kind.leash) {
          this.state = 'return';
          break;
        }
        if (this.kind.moves) {
          if (this.cooldown <= 0) this.weary = false;
          this.turnTo(toHero, this.weary ? 1.6 : 6, dt);
          const s = this.cooldown <= 0 && Math.abs(angleDiff(this.facing, toHero)) < 0.9 ? this.pickMove(dist) : null;
          if (s) {
            this.go(s);
            break;
          }
          // Spent, she stands and gets her breath back; else she comes on, at a run if he is far.
          this.running = !this.weary && (this.running ? dist > 3.6 : dist > 4.6);
          const near = 1.7 * this.kind.scale;
          ahead = this.weary ? (this.cooldown < 0.7 ? THREE.MathUtils.clamp((dist - near) * 2, 0, WALK) : 0) : THREE.MathUtils.clamp((dist - near) * 2.4, -1, this.running ? RUN : WALK * 1.25);
          break;
        }
        this.turnTo(toHero, 6, dt);
        const facingHim = Math.abs(angleDiff(this.facing, toHero)) < 0.5;
        if (this.cooldown <= 0 && facingHim) {
          // Fighting beside others, he lets the last one's blow go by first.
          // He settles on something first and then closes to where it reaches:
          // else the longest reach would always win.
          this.planFor += dt;
          if (!this.plan || this.planFor > 1.6 || dist < SWINGS[this.plan[0]].from * this.kind.scale) {
            this.plan = this.choose(dist);
            this.planFor = 0;
          }
          const s = this.plan && this.turn > 0.9 && !this.current && dist < SWINGS[this.plan[0]].reach * this.kind.scale ? this.plan : null;
          if (s && Math.random() < dt * SWINGS[s[0]].eager) {
            this.queue = s.slice(1);
            this.lastString = s;
            this.plan = null;
            this.startSwing(s[0]);
          }
        }
        if (this.state !== 'chase') break;
        // Comes at a run, and drops to a walk well inside that distance, so
        // that he does not flicker between the two; then the nearer he is
        // to where he wants to stand, the slower.
        const size = this.kind.scale;
        this.running = this.running ? dist > 3.6 : dist > (this.kind.boss ? 4.6 : 5.2);
        const waiting = this.cooldown > 0;
        const stand = (waiting ? 2.5 : 1.35) * size;
        ahead = THREE.MathUtils.clamp((dist - stand) * 2.4, -1.0, this.running ? RUN : WALK * 1.25);
        // Waiting for his opening he circles, shield up if he is wary.
        this.sideFor -= dt;
        if (this.sideFor <= 0) {
          this.sideFor = 1.2 + Math.random() * 2;
          this.side = Math.random() < 0.25 ? 0 : Math.random() < 0.5 ? -1 : 1;
          if (waiting && this.kind.wary > Math.random()) this.guardFor = 1 + Math.random() * 1.4;
        }
        if (waiting && dist < 4.5) aside = this.side * 0.85;
        break;
      }
      case 'swing': {
        // Tracks the hero through the wind-up, then is committed.
        const move: Move = SWINGS[this.swing];
        const hits = move.hits;
        if (this.kind.moves && this.gliding) {
          // (Steered already.)
        } else if (this.t < hits[0][0] - 0.2) this.turnTo(toHero, 4, dt);
        // Between the cuts of a long one he follows him a little.
        else if (hits.length > 2 && !hits.some(([a, b]) => this.t > a - 0.15 && this.t < b)) this.turnTo(toHero, 0.7, dt);
        if (move.area && this.t >= hits[0][0] && this.t - dt < hits[0][0]) this.erupted = true;
        // The next of the string follows on as this one's cut runs out, if
        // there is still someone in front of him to hit.
        const next = this.queue[0];
        if (next && this.t > hits[hits.length - 1][1] + 0.14) {
          this.queue.shift();
          if (hero.alive && dist < Math.max(SWINGS[next].reach, 2.4) * this.kind.scale * 1.25 && Math.abs(angleDiff(this.facing, toHero)) < 1.5) this.startSwing(next);
          else this.queue.length = 0;
        }
        const a = this.current;
        // (Of the slide's two cuts the boss makes only the first.)
        if (a && this.t >= (this.kind.moves && this.swing === 'attack' ? 1.15 : a.getClip().duration - 0.22)) this.endSwing();
        break;
      }
      case 'stagger':
        if (this.t > this.staggerFor) {
          this.current = null;
          this.state = 'chase';
          this.weary = !!this.kind.moves;
          this.cooldown = Math.max(this.cooldown, this.kind.moves ? REGAIN : 0.35);
        }
        break;
      case 'dead':
        this.deadFor += dt;
        break;
      case 'rouse': {
        if (this.t >= BURST_AT && this.t - dt < BURST_AT) this.erupted = true;
        const a = this.current;
        if (a && this.t >= a.getClip().duration - 0.05) {
          this.state = 'chase';
          this.cooldown = 1.2;
        }
        break;
      }
    }

    // His pace eases towards what he wants.
    const size = this.kind.scale;
    // (In the middle of a move he goes only where that takes him.)
    const planted = !this.current && (this.state === 'chase' || this.state === 'return' || this.state === 'guard') ? 1 : 0;
    const ease = 1 - Math.exp(-dt * (planted ? 7 : 16));
    this.pace.x += (aside * planted - this.pace.x) * ease;
    this.pace.y += (ahead * planted * (this.kind.gait === 'heavy' ? 0.88 : 1) - this.pace.y) * ease;
    if (!ahead && !aside && this.pace.length() < 0.05) this.pace.set(0, 0);
    this.guardFor -= dt;
    this.guard += THREE.MathUtils.clamp((this.guardFor > 0 && this.state === 'chase' && this.kind.shield ? (this.current ? 0.62 : 1) : this.kind.gait === 'shielded' && this.state === 'chase' && !this.current ? 0.5 : 0) - this.guard, -dt * 6, dt * 6);
    this.blend(dt);
    const speed = this.pace.length();

    // Move: along his course, plus whatever his clip carries him.
    this.roundFor = Math.max(0, this.roundFor - dt);
    const way = this.facing + (speed > 1e-3 ? Math.atan2(this.pace.x, this.pace.y) : 0) + (this.roundFor > 0 ? this.round : 0);
    const step = new THREE.Vector2(Math.sin(way) * speed * size * dt, Math.cos(way) * speed * size * dt);
    const tr = this.current ? this.src.travel[this.current.getClip().name.replace('+', '')] : undefined;
    if (tr && this.current) {
      const now = this.travelOf(tr, this.current.time);
      const d = now.clone().sub(this.travelAt).multiplyScalar(size);
      this.travelAt.copy(now);
      // Clip space (x left, z forward) turned to his facing.
      const c = Math.cos(this.facing);
      const s = Math.sin(this.facing);
      step.x += d.x * c + d.y * s;
      step.y += -d.x * s + d.y * c;
    }
    step.addScaledVector(this.glide, dt);
    step.addScaledVector(this.shove, dt);
    this.shove.multiplyScalar(Math.exp(-dt * SHOVE_DECAY));
    const next = { x: this.pos.x + step.x, z: this.pos.z + step.y };
    colliders.resolve(next, RADIUS * size);
    // Up against a wall and getting nowhere: go round it, by one side and,
    // if that does not do, by the other.
    const gone = Math.hypot(next.x - this.pos.x, next.z - this.pos.z);
    this.stuck = speed > 0.3 && gone < speed * size * dt * 0.5 ? this.stuck + dt : Math.max(0, this.stuck - dt);
    if (this.stuck > 0.25) {
      this.stuck = 0;
      this.side = -this.side;
      this.round = this.round ? -this.round : Math.random() < 0.5 ? 1.45 : -1.45;
      this.roundFor = ahead > 0.5 ? 1.4 : 0;
    }
    // Not into the hero.
    const sx = next.x - hero.pos.x;
    const sz = next.z - hero.pos.z;
    const sd = Math.hypot(sx, sz);
    if (hero.alive && this.alive && sd < this.gap && sd > 1e-4) {
      next.x = hero.pos.x + (sx / sd) * this.gap;
      next.z = hero.pos.z + (sz / sd) * this.gap;
    }
    this.pos.set(next.x, heightAt(next.x, next.z), next.z);

    for (const b of this.loose) b.bone.quaternion.copy(b.was);
    this.mixer.update(dt);
    this.lurch(dt, planted);
    if (speed > 0.3 && planted) {
      const half = Math.floor(this.stride * 2);
      if (half !== this.stepAt) this.steps++;
      this.stepAt = half;
    }
    this.sync();
    if (this.cape?.mesh.visible) this.cape.update(dt, this.pos, _back.set(-Math.sin(this.facing), 0, -Math.cos(this.facing)), size);
  }

  /** A dead man's walk: bent forward, rolling over each step, his head hanging to one side. */
  private lurch(dt: number, planted: number) {
    if (!this.loose.length) return;
    const spent = !!this.kind.moves;
    this.slack += ((planted && this.alive && (!spent || this.weary) ? 1 : 0) - this.slack) * (1 - Math.exp(-dt * (spent ? 3.5 : 6)));
    for (const b of this.loose) b.was.copy(b.bone.quaternion);
    if (this.slack < 0.01) return;
    const go = Math.min(1, this.pace.length() / 1.2);
    const roll = Math.sin(this.stride * Math.PI * 2);
    const [spine, neck] = this.loose;
    if (spent) {
      // Bowed over, breathing hard.
      const breath = Math.sin(this.burnT.value * 4.6);
      spine.bone.quaternion.premultiply(_turn.setFromEuler(_bend.set((0.3 + 0.06 * breath) * this.slack, 0, 0)));
      neck.bone.quaternion.premultiply(_turn.setFromEuler(_bend.set((0.22 - 0.05 * breath) * this.slack, 0, 0)));
      return;
    }
    spine.bone.quaternion.premultiply(_turn.setFromEuler(_bend.set((0.13 + 0.05 * go * Math.abs(roll)) * this.slack, 0, 0.15 * go * roll * this.slack)));
    neck.bone.quaternion.premultiply(_turn.setFromEuler(_bend.set(0.06 * this.slack, 0, (0.28 - 0.12 * go * roll) * this.slack)));
  }

  /** Moved aside a little by one of his fellows. */
  nudge(x: number, z: number) {
    const next = { x: this.pos.x + x, z: this.pos.z + z };
    colliders.resolve(next, RADIUS * this.kind.scale);
    this.pos.set(next.x, heightAt(next.x, next.z), next.z);
    this.sync();
  }

  private startSwing(s: Swing) {
    this.state = 'swing';
    this.swing = s;
    this.swingHit = SWINGS[this.swing].hits.map(() => false);
    this.t = 0;
    this.aimAt.set(0, 0);
    this.hopTop = 0;
    this.swings++;
    this.guardFor = 0;
    this.held = !this.kind.moves && Math.random() < 0.2;
    this.play(s);
  }

  private endSwing() {
    this.state = 'chase';
    this.queue.length = 0;
    this.current = null;
    this.sideFor = 0;
    if (this.kind.moves && this.left > 0) {
      // (Not done with him yet.)
      this.cooldown = PAUSE[0] + Math.random() * PAUSE[1];
      return;
    }
    this.weary = !!this.kind.moves;
    const [least, more] = this.kind.rest;
    this.cooldown = (least + Math.random() * more) * (!this.roused ? 1 : this.kind.moves ? 0.9 : 0.45);
  }

  /** Attacks that suit this distance, picked by how fond of them he is; not the same again if he can help it. */
  private choose(dist: number): Swing[] | null {
    const size = this.kind.scale;
    let sum = 0;
    let pick: Swing[] | null = null;
    const all = this.roused && this.kind.roused ? [...this.kind.strings, ...this.kind.roused] : this.kind.strings;
    for (const [string, fond] of all) {
      const s = SWINGS[string[0]];
      // (The rushing ones only from where they reach; for the rest he can step in.)
      if (dist < s.from * size || (s.from > 0 && dist > s.reach * size)) continue;
      const w = string === this.lastString ? fond * 0.15 : fond;
      sum += w;
      if (Math.random() * sum < w) pick = string;
    }
    return pick;
  }

  /** Begin a move; the ones before it fade as it comes in. */
  private play(name: string, rate = 1) {
    let next = this.actions.get(name);
    // Still showing from last time: use its double.
    if (next && this.share.get(next)! > 0.02) {
      const other = this.actions.get(name + '+')!;
      if (this.share.get(other)! < this.share.get(next)!) next = other;
    }
    if (!next) return;
    next.reset();
    next.setEffectiveTimeScale(rate);
    next.setEffectiveWeight(this.share.get(next)!);
    next.play();
    this.current = next;
    this.travelAt.set(0, 0);
  }

  /** Share him out between standing, the steps in each direction, and the move he is in. */
  private blend(dt: number) {
    // A flinch or a turned blow is over when it is over, whatever he does next.
    const c = this.current;
    if (c && (this.state === 'chase' || this.state === 'return' || this.state === 'guard') && c.time >= c.getClip().duration - 0.2) this.current = null;
    const v = this.pace.length();
    const moving = this.current ? 0 : THREE.MathUtils.smoothstep(v, 0.05, 0.75);
    const run = THREE.MathUtils.smoothstep(this.pace.y, 1.9, 3.3);
    const f = v > 1e-3 ? this.pace.y / v : 1;
    const l = v > 1e-3 ? this.pace.x / v : 0;
    const want: Record<string, number> = {
      idle: this.current ? 0 : 1 - moving,
      run: moving * run,
      walk: moving * (1 - run) * (f > 0 ? f * f : 0),
      back: moving * (1 - run) * (f < 0 ? f * f : 0),
      left: moving * (1 - run) * (l > 0 ? l * l : 0),
      right: moving * (1 - run) * (l < 0 ? l * l : 0),
    };
    let sum = 0;
    for (const [name, a] of this.actions) {
      if (name === 'guard') continue;
      const to = a === this.current ? 1 : (want[name] ?? 0);
      const was = this.share.get(a)!;
      const now = was + THREE.MathUtils.clamp(to - was, -dt * FADE, dt * FADE);
      this.share.set(a, now);
      sum += now;
    }
    // The feet keep one time between them, at the pace he is really going.
    let turn = 0;
    let of = 0;
    for (const [name, pace] of Object.entries(LOOPS)) {
      const a = this.actions.get(name)!;
      const w = this.share.get(a)!;
      turn += (w * Math.min(1.6, v / pace)) / a.getClip().duration;
      of += w;
    }
    if (of > 1e-3) this.stride = (this.stride + (turn / of) * dt) % 1;
    for (const [name, a] of this.actions) {
      const w = this.share.get(a)!;
      if (name === 'guard') {
        // So much of the arms, whatever the rest are doing.
        const part = Math.min(0.92, THREE.MathUtils.smoothstep(this.guard, 0, 1));
        a.setEffectiveWeight(part / (1 - part));
        continue;
      }
      a.setEffectiveWeight(w / (sum || 1));
      if (name in LOOPS) {
        a.setEffectiveTimeScale(0);
        a.time = this.stride * a.getClip().duration;
      } else if (w <= 0 && name !== 'idle' && a !== this.current) a.stop();
    }
  }

  private travelOf(tr: { fps: number; xz: number[] }, time: number) {
    const n = tr.xz.length / 2;
    const f = Math.min(Math.max(time * tr.fps, 0), n - 1);
    const i = Math.floor(f);
    const j = Math.min(i + 1, n - 1);
    const u = f - i;
    return new THREE.Vector2(tr.xz[i * 2] + (tr.xz[j * 2] - tr.xz[i * 2]) * u, tr.xz[i * 2 + 1] + (tr.xz[j * 2 + 1] - tr.xz[i * 2 + 1]) * u);
  }

  private turnTo(target: number, rate: number, dt: number) {
    const d = angleDiff(target, this.facing);
    this.facing += THREE.MathUtils.clamp(d, -rate * dt, rate * dt);
  }

  private sync() {
    this.root.position.copy(this.pos).y += this.hop;
    this.root.rotation.y = this.facing;
  }
}

const _back = new THREE.Vector3();
const _turn = new THREE.Quaternion();
const _bend = new THREE.Euler();

function angleDiff(a: number, b: number) {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}
