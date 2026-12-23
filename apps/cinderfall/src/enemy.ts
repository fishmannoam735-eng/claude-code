import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { fetchAsGlb } from './hero';
import { heightAt } from './terrain';
import { colliders } from './collision';

// The Fallen Paladin: a Mixamo knight with sword and shield, played straight
// from his own clips (his own rig, so nothing to retarget). He stands guard,
// comes for the hero once he sees him, swings with a wind-up you can read,
// flinches when struck, and falls.

/** His two attacks: when the blade is live (seconds into the clip), and what it costs the hero. */
const SWINGS = {
  // A quick cut, close in, after half a second's wind-up.
  slash: { hits: [[0.53, 0.8]] as [number, number][], damage: 18, reach: 1.9 },
  // A lunge of two metres with two cuts (from 2 to 3 m out; further and the first cut falls short), forehand then backhand: the one to
  // roll through (or back away from).
  attack: { hits: [[0.7, 0.95], [1.3, 1.5]] as [number, number][], damage: 24, reach: 3.0 },
};
type Swing = keyof typeof SWINGS;

const SEE = 8; // notices the hero this close (metres)
const LEASH = 22; // gives up this far from where he stands guard
const RADIUS = 0.4;
const WALK = 1.41; // the clips' own ground speeds, so the feet do not slide
const RUN = 3.86;
const MAX_HP = 100;
/** After a parry: how long he reels (seconds), and how much harder the first blow lands. */
const OPEN_FOR = 1.7;
const RIPOSTE = 2.5;
const SHOVE_DECAY = 7;
/** Centre to centre, he and the hero never come closer: shield and shoulders do not pass into each other. */
export const BODY_GAP = 1.0;

type State = 'guard' | 'chase' | 'swing' | 'stagger' | 'dead' | 'return';

/** What he needs to know of the hero each frame. */
export interface Target {
  pos: THREE.Vector3;
  alive: boolean;
}

export class Enemy {
  readonly root = new THREE.Group();
  readonly name = 'Fallen Paladin';
  readonly radius = 0.38;
  hp = MAX_HP;
  readonly maxHp = MAX_HP;
  /** Seen the hero and fighting (for the health bar). */
  engaged = false;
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
  private travel: Record<string, { fps: number; xz: number[] }> = {};
  private travelAt = new THREE.Vector2();
  private hand: THREE.Bone | null = null;
  private blade = { base: new THREE.Vector3(), tip: new THREE.Vector3() };
  private mats: THREE.MeshStandardMaterial[] = [];
  private ready = false;
  /** Feet put down so far, and swings and falls begun (for the sounds). */
  steps = 0;
  swings = 0;
  private stepAt = 0;
  /** Metres, hilt to tip (for checking). */
  bladeLength = 0;

  async load(url: string) {
    const glb = await fetchAsGlb(url);
    const gltf = await new GLTFLoader().parseAsync(glb, '');
    const model = gltf.scene;
    model.traverse((o) => {
      if ((o as THREE.Object3D).userData?.travel) this.travel = o.userData.travel;
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      const m = mesh.material as THREE.MeshStandardMaterial;
      m.metalness = 0.45;
      m.roughness = 0.55;
      m.emissive = new THREE.Color(0xff5a3a);
      m.emissiveIntensity = 0;
      this.mats.push(m);
    });
    this.root.add(model);
    this.findBlade(model);
    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of gltf.animations) {
      const a = this.mixer.clipAction(clip);
      if (!['idle', 'walk', 'run'].includes(clip.name)) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      this.actions.set(clip.name, a);
    }
    this.play('idle', 0);
    this.ready = true;
  }

  /** Stand guard at (x, z), looking along `facing`. */
  place(x: number, z: number, facing: number) {
    this.home.set(x, heightAt(x, z), z);
    this.homeFacing = facing;
    this.reset();
  }

  /** Back to his post, whole (the hero has died, or he has lain dead a while). */
  reset() {
    this.pos.copy(this.home);
    this.facing = this.homeFacing;
    this.hp = MAX_HP;
    this.state = 'guard';
    this.engaged = false;
    this.cooldown = 0;
    this.broken = false;
    this.shove.set(0, 0);
    this.root.visible = true;
    if (this.ready) this.play('idle', 0);
    this.sync();
  }

  get alive() {
    return this.state !== 'dead';
  }

  /** The vertical axis of his body (world), for the hero's hit tests. */
  axis(a: THREE.Vector3, b: THREE.Vector3) {
    a.copy(this.pos).y += 0.45;
    b.copy(this.pos).y += 1.6;
  }

  /** His blade (world), hilt end to tip. */
  bladeSegment(a: THREE.Vector3, b: THREE.Vector3) {
    if (!this.hand) return false;
    this.hand.updateWorldMatrix(true, false);
    a.copy(this.blade.base).applyMatrix4(this.hand.matrixWorld);
    b.copy(this.blade.tip).applyMatrix4(this.hand.matrixWorld);
    return true;
  }

  /** In a swing, between wind-up and follow-through, and not yet landed. */
  get swingLive(): number {
    return this.liveCut() >= 0 ? SWINGS[this.swing].damage : 0;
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
    if (!this.alive) return false;
    // Thrown open by a parry: the first blow after it goes deep.
    if (this.open) damage *= RIPOSTE;
    if (push && from) {
      const dx = this.pos.x - from.x;
      const dz = this.pos.z - from.z;
      const d = Math.hypot(dx, dz) || 1;
      this.shove.set(dx / d, dz / d).multiplyScalar(push * SHOVE_DECAY);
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
    if (!this.ready) return;
    this.t += dt;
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
        if (hero.alive && dist < SEE) {
          this.state = 'chase';
          this.engaged = true;
        }
        break;
      case 'return':
        if (hero.alive && dist < SEE * 0.75) {
          this.state = 'chase';
          break;
        }
        this.turnTo(Math.atan2(this.home.x - this.pos.x, this.home.z - this.pos.z), 5, dt);
        speed = WALK;
        this.hp = Math.min(MAX_HP, this.hp + 15 * dt);
        if (fromHome < 0.4) {
          this.state = 'guard';
          this.engaged = false;
        }
        break;
      case 'chase': {
        if (!hero.alive || fromHome > LEASH) {
          this.state = 'return';
          break;
        }
        this.turnTo(toHero, 6, dt);
        const facingHim = Math.abs(angleDiff(this.facing, toHero)) < 0.5;
        if (this.cooldown <= 0 && facingHim) {
          if (dist < SWINGS.slash.reach) this.startSwing('slash');
          else if (dist > 2.0 && dist < SWINGS.attack.reach && Math.random() < dt * 4) this.startSwing('attack');
        }
        if (this.state !== 'chase') break;
        // Closes in at a run, then circles in at a walk, keeping his
        // distance while he waits for his next opening.
        if (dist > 4.5) speed = RUN;
        else if (dist > (this.cooldown > 0 ? 2.4 : 1.5)) speed = WALK;
        break;
      }
      case 'swing': {
        // Tracks the hero through the wind-up, then is committed.
        if (this.t < SWINGS[this.swing].hits[0][0] - 0.2) this.turnTo(toHero, 4, dt);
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
        // After a while he is gone, and back at his post.
        if (this.deadFor > 9) this.reset();
        break;
    }

    // Walk/run/idle while moving about (not in a swing, a flinch or death).
    if (this.state === 'guard' || this.state === 'chase' || this.state === 'return') {
      const want = speed >= RUN ? 'run' : speed > 0 ? 'walk' : 'idle';
      if (this.current !== this.actions.get(want)) this.play(want, 0.25);
    }

    // Move: along his facing, plus whatever his clip carries him.
    const step = new THREE.Vector2(Math.sin(this.facing) * speed * dt, Math.cos(this.facing) * speed * dt);
    const tr = this.current ? this.travel[this.current.getClip().name] : undefined;
    if (tr && this.current) {
      const now = this.travelOf(tr, this.current.time);
      const d = now.clone().sub(this.travelAt);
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
    colliders.resolve(next, RADIUS);
    // Not into the hero.
    const sx = next.x - hero.pos.x;
    const sz = next.z - hero.pos.z;
    const sd = Math.hypot(sx, sz);
    if (hero.alive && this.alive && sd < BODY_GAP && sd > 1e-4) {
      next.x = hero.pos.x + (sx / sd) * BODY_GAP;
      next.z = hero.pos.z + (sz / sd) * BODY_GAP;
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
    this.cooldown = 1.1 + Math.random() * 1.2;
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

  /**
   * Find his sword: its own small mesh, on a bone in his right hand
   * ("Sword_joint"). In that bone's space, the point furthest from it is the
   * blade's tip; the blade starts a hand's width out.
   */
  private findBlade(model: THREE.Object3D) {
    model.updateMatrixWorld(true);
    let best = 0;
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
          this.hand = bone;
        }
      }
    });
    if (!this.hand) return;
    const scale = this.hand.getWorldScale(new THREE.Vector3()).x;
    this.blade.base.copy(this.blade.tip).setLength(0.15 / scale);
    this.bladeLength = best * scale;
  }
}

function angleDiff(a: number, b: number) {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}
