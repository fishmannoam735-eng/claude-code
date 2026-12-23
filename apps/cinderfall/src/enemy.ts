import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneRig } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { fetchAsGlb } from './hero';
import { heightAt } from './terrain';
import { colliders } from './collision';

// The enemies: one Mixamo knight with sword and shield, played straight from
// his own clips (his own rig, so nothing to retarget), dressed and driven in
// four ways. Each stands guard, comes for the hero once he sees him, swings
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
} satisfies Record<string, { hits: [number, number][]; damage: number; from: number; reach: number; eager: number }>;
type Swing = keyof typeof SWINGS;

/** What sets one kind of enemy apart from another. */
export interface Kind {
  name: string;
  hp: number;
  /** Embers he leaves. */
  embers: number;
  /** His attacks, and how often he picks each. */
  swings: Partial<Record<Swing, number>>;
  /** What his blows cost against the figures above. */
  might: number;
  /** Rest between attacks, seconds: at least, and up to so much more. */
  rest: [number, number];
  /** Notices the hero this close, and gives up this far from his post (metres). */
  see: number;
  leash: number;
  scale: number;
  tint: number;
  helmet: boolean;
  shield: boolean;
  /** How much harm, near together, it takes to make him flinch (0: any). */
  poise: number;
  /** Bearing: `burn` lights the cracks in his armour, and he rises again harder at half his health. */
  boss?: boolean;
}

export const KINDS = {
  soldier: {
    name: 'Ashen Soldier', hp: 45, embers: 40, swings: { slash: 1, cut: 1 }, might: 0.75, rest: [1.5, 1.4],
    see: 9, leash: 22, scale: 0.97, tint: 0xc9b69c, helmet: false, shield: false, poise: 0,
  },
  guard: {
    name: 'Ash Guard', hp: 70, embers: 80, swings: { slash: 2, attack: 1 }, might: 0.9, rest: [1.3, 1.2],
    see: 9, leash: 24, scale: 1, tint: 0xb9c0cc, helmet: true, shield: true, poise: 0,
  },
  paladin: {
    name: 'Fallen Paladin', hp: 110, embers: 220, swings: { slash: 2, attack: 1 }, might: 1, rest: [1.1, 1.2],
    see: 10, leash: 26, scale: 1.08, tint: 0xffffff, helmet: true, shield: true, poise: 0,
  },
  boss: {
    name: 'Garrod, the Cinder Knight', hp: 380, embers: 1500, swings: { slash: 2, cut: 1, combo: 2, spin: 1.4, leap: 1 }, might: 0.95, rest: [1.1, 0.9],
    see: 0, leash: 999, scale: 1.42, tint: 0x6b6460, helmet: true, shield: true, poise: 62, boss: true,
  },
} satisfies Record<string, Kind>;

/** Drawn and moved within this of the hero (metres). */
const SHOW = 48;
const RADIUS = 0.4;
const WALK = 1.41; // the clips' own ground speeds, so the feet do not slide
const RUN = 3.86;
/** After a parry: how long he reels (seconds), and how much harder the first blow lands. */
const OPEN_FOR = 1.7;
const RIPOSTE = 2.5;
const SHOVE_DECAY = 7;
/** When, getting up for the second half of the fight, the fire bursts out of him (seconds into the clip). */
const BURST_AT = 1.05;
/** Centre to centre, he and the hero never come closer: shield and shoulders do not pass into each other. */
export const BODY_GAP = 1.0;

type State = 'guard' | 'chase' | 'swing' | 'stagger' | 'dead' | 'return' | 'rouse';

/** What he needs to know of the hero each frame. */
export interface Target {
  pos: THREE.Vector3;
  alive: boolean;
}

/** The model, loaded once and copied for each enemy. */
export class EnemyModel {
  travel: Record<string, { fps: number; xz: number[] }> = {};
  blade = { base: new THREE.Vector3(), tip: new THREE.Vector3(), bone: '' };

  private constructor(
    readonly scene: THREE.Object3D,
    readonly animations: THREE.AnimationClip[],
  ) {}

  static async load(url: string) {
    const glb = await fetchAsGlb(url);
    const gltf = await new GLTFLoader().parseAsync(glb, '');
    const m = new EnemyModel(gltf.scene, gltf.animations);
    gltf.scene.traverse((o) => {
      if (o.userData?.travel) m.travel = o.userData.travel;
    });
    m.findBlade();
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
  }}

/** Cracks of fire in the boss's armour, by how much he burns. */
function cinder(m: THREE.MeshStandardMaterial, burn: { value: number }, time: { value: number }) {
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
          vec3 bp = vBind * 0.17;
          float n = bn(bp) * 0.65 + bn(bp * 2.3) * 0.35;
          float off = abs(n - 0.5);
          float crack = 1.0 - smoothstep(0.0, 0.02 + 0.014 * uBurn, off);
          crack = crack * 0.8 + 0.13 * uBurn * (1.0 - smoothstep(0.0, 0.13, off));
          float where = smoothstep(0.62 - 0.5 * uBurn, 0.8 - 0.3 * uBurn, bn(vBind * 0.035 + 7.0));
          float beat = 0.75 + 0.25 * sin(uBurnT * 2.6 + vBind.y * 0.03);
          totalEmissiveRadiance += vec3(1.0, 0.24, 0.04) * crack * where * beat * (0.5 + 1.6 * uBurn);
        }`);
  };
  m.customProgramCacheKey = () => 'cinder';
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
  /** Which of the swing's cuts have landed. */
  private swingHit: boolean[] = [];
  private cooldown = 0;
  /** Staggered by a parry rather than a blow. */
  private broken = false;
  /** Being driven back (metres per second, world x/z). */
  private shove = new THREE.Vector2();
  private deadFor = 0;
  facing = 0;
  readonly pos = new THREE.Vector3();
  private home = new THREE.Vector3();
  private homeFacing = 0;
  private mixer!: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private current: THREE.AnimationAction | null = null;
  private travelAt = new THREE.Vector2();
  private hand: THREE.Bone | null = null;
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
        if (/Shield/.test(mesh.name)) mesh.visible = k.shield;
        if (/Helmet/.test(mesh.name)) mesh.visible = k.helmet;
        const was = mesh.material as THREE.MeshStandardMaterial;
        let m = mats.get(was);
        if (!m) {
          m = was.clone();
          m.metalness = 0.12;
          m.roughness = k.shield ? 0.55 : 0.75;
          // Lifted, or against the low sun they are black cut-outs.
          m.color = new THREE.Color(k.tint).multiplyScalar(k.boss ? 6 : 4.6);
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
    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of src.animations) {
      const a = this.mixer.clipAction(clip);
      if (!['idle', 'walk', 'run'].includes(clip.name)) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      this.actions.set(clip.name, a);
    }
    this.play('idle', 0);
  }

  /** Stand guard at (x, z), looking along `facing`. */
  place(x: number, z: number, facing: number) {
    this.home.set(x, heightAt(x, z), z);
    this.homeFacing = facing;
    this.reset();
  }

  /** Back to his post, whole (the hero has died, or rested). */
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
    this.play('idle', 0);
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
    a.copy(this.src.blade.base).applyMatrix4(this.hand.matrixWorld);
    b.copy(this.src.blade.tip).applyMatrix4(this.hand.matrixWorld);
    return true;
  }

  /** In a swing, between wind-up and follow-through, and not yet landed. */
  get swingLive(): number {
    return this.liveCut() >= 0 ? Math.round(SWINGS[this.swing].damage * this.kind.might * (this.roused ? 1.15 : 1)) : 0;
  }

  private liveCut() {
    if (this.state !== 'swing') return -1;
    return SWINGS[this.swing].hits.findIndex(([a, b], i) => !this.swingHit[i] && this.t >= a && this.t <= b);
  }

  /** The cut met the hero. If it hurt him the whole swing is spent; if he rolled through it, a second cut can still land. */
  landed(hurt: boolean) {
    const i = this.liveCut();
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
    // Thrown open by a parry: the first blow after it goes deep.
    if (this.open) damage *= RIPOSTE;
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
      this.play('death', 0.12);
      return true;
    }
    if (this.kind.boss) {
      if (!this.roused && this.hp <= this.maxHp / 2) {
        this.roused = true;
        this.state = 'rouse';
        this.t = 0;
        this.play('rouse', 0.15);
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
      this.play('impact', 0.08, 0.7);
      this.cooldown = Math.max(this.cooldown, 0.3);
      return false;
    }
    // Every blow tells: he reels, and a swing he was in is lost. But after
    // three flinches close together he shrugs off the next and carries on
    // (poise), so he cannot be kept reeling for ever.
    if (this.sinceFlinch > 2.5) this.flinches = 0;
    if (this.flinches >= 3) {
      // Dug in: blows do not stop him for a moment, long enough to answer.
      this.flinches = 0;
      this.armour = 1.2;
    }
    if (this.armour <= 0 || push) {
      this.flinches++;
      this.sinceFlinch = 0;
      this.state = 'stagger';
      this.t = 0;
      // A light blow rocks him briefly; a heavy one for the whole flinch.
      this.broken = false;
      this.staggerFor = push ? 0.85 : heavy ? 0.62 : 0.42;
      this.play('impact', 0.08, push ? 0.8 : 1);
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
    this.play('impact', 0.06, 0.4);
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
    if (far > SHOW && this.state === 'guard') return;
    if (this.state === 'dead' && this.deadFor > 11) return;
    // Burning, everything he does is quicker.
    dt *= this.roused && this.state !== 'rouse' ? 1.16 : 1;
    this.t += dt;
    this.poiseLeft = Math.min(this.kind.poise, this.poiseLeft + dt * 9);
    this.burnT.value += dt;
    const heat = !this.kind.boss ? 0 : this.state === 'dead' ? 0 : this.roused ? 1 : 0.12;
    this.burn.value += (heat - this.burn.value) * Math.min(1, dt * 1.6);
    this.cooldown -= dt;
    this.sinceFlinch += dt;
    this.armour -= dt;
    this.flash = Math.max(0, this.flash - dt * 5);
    for (const m of this.mats) m.emissiveIntensity = this.flash * 0.35;

    const dx = hero.pos.x - this.pos.x;
    const dz = hero.pos.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const toHero = Math.atan2(dx, dz);
    const fromHome = Math.hypot(this.pos.x - this.home.x, this.pos.z - this.home.z);
    let speed = 0;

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
        speed = WALK;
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
        this.turnTo(toHero, 6, dt);
        const facingHim = Math.abs(angleDiff(this.facing, toHero)) < 0.5;
        if (this.cooldown <= 0 && facingHim) {
          // Fighting beside others, he lets the last one's blow go by first.
          const s = this.turn > 0.9 ? this.choose(dist) : null;
          if (s && Math.random() < dt * SWINGS[s].eager) this.startSwing(s);
        }
        if (this.state !== 'chase') break;
        // Closes in at a run, then circles in at a walk, keeping his
        // distance while he waits for his next opening.
        if (dist > 4.5) speed = RUN;
        else if (dist > (this.cooldown > 0 ? 2.4 : 1.5) * this.kind.scale) speed = this.kind.boss && dist > 3.4 ? RUN : WALK;
        break;
      }
      case 'swing': {
        // Tracks the hero through the wind-up, then is committed.
        const hits: [number, number][] = SWINGS[this.swing].hits;
        if (this.t < hits[0][0] - 0.2) this.turnTo(toHero, 4, dt);
        // Between the cuts of a long one he follows him a little.
        else if (hits.length > 2 && !hits.some(([a, b]) => this.t > a - 0.15 && this.t < b)) this.turnTo(toHero, 0.7, dt);
        const a = this.current;
        if (a && this.t >= a.getClip().duration - 0.05) this.endSwing();
        break;
      }
      case 'stagger':
        if (this.t > this.staggerFor) {
          this.state = 'chase';
          this.cooldown = Math.max(this.cooldown, 0.35);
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
          this.cooldown = 0.2;
        }
        break;
      }
    }

    // Walk/run/idle while moving about (not in a swing, a flinch or death).
    if (this.state === 'guard' || this.state === 'chase' || this.state === 'return') {
      const want = speed >= RUN ? 'run' : speed > 0 ? 'walk' : 'idle';
      if (this.current !== this.actions.get(want)) this.play(want, 0.25);
    }

    // Move: along his facing, plus whatever his clip carries him.
    const size = this.kind.scale;
    this.roundFor = Math.max(0, this.roundFor - dt);
    const way = this.facing + (this.roundFor > 0 ? this.round : 0);
    const step = new THREE.Vector2(Math.sin(way) * speed * size * dt, Math.cos(way) * speed * size * dt);
    const tr = this.current ? this.src.travel[this.current.getClip().name] : undefined;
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
    step.addScaledVector(this.shove, dt);
    this.shove.multiplyScalar(Math.exp(-dt * SHOVE_DECAY));
    const next = { x: this.pos.x + step.x, z: this.pos.z + step.y };
    colliders.resolve(next, RADIUS * size);
    // Up against a wall and getting nowhere: go round it, by one side and,
    // if that does not do, by the other.
    const gone = Math.hypot(next.x - this.pos.x, next.z - this.pos.z);
    this.stuck = speed > 0 && gone < speed * size * dt * 0.5 ? this.stuck + dt : Math.max(0, this.stuck - dt);
    if (this.stuck > 0.25) {
      this.stuck = 0;
      this.round = this.round ? -this.round : Math.random() < 0.5 ? 1.45 : -1.45;
      this.roundFor = 1.4;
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

    this.mixer.update(dt);
    if (this.current && speed > 0) {
      const half = Math.floor((this.current.time / this.current.getClip().duration) * 2);
      if (half !== this.stepAt) this.steps++;
      this.stepAt = half;
    }
    this.sync();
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
    this.swings++;
    this.play(s, 0.12);
  }

  private endSwing() {
    this.state = 'chase';
    const [least, more] = this.kind.rest;
    this.cooldown = (least + Math.random() * more) * (this.roused ? 0.45 : 1);
  }

  /** An attack that suits this distance, picked by how fond of it he is. */
  private choose(dist: number): Swing | null {
    const size = this.kind.scale;
    let sum = 0;
    let pick: Swing | null = null;
    for (const [name, w] of Object.entries(this.kind.swings) as [Swing, number][]) {
      const s = SWINGS[name];
      if (dist < s.from * size || dist > s.reach * size) continue;
      sum += w;
      if (Math.random() * sum < w) pick = name;
    }
    return pick;
  }

  private play(name: string, fade: number, rate = 1) {
    const next = this.actions.get(name);
    if (!next) return;
    next.reset();
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.setEffectiveTimeScale(rate);
    next.play();
    if (this.current && this.current !== next && fade > 0) this.current.crossFadeTo(next, fade, false);
    else if (this.current && this.current !== next) this.current.stop();
    this.current = next;
    this.travelAt.set(0, 0);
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
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.facing;
  }
}

function angleDiff(a: number, b: number) {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}
