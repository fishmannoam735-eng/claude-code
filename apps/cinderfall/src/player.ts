import * as THREE from 'three';
import { heightAt, WALK_LIMIT, START } from './terrain';
import { colliders } from './collision';
import type { Input } from './input';
import type { Hero } from './hero';
import { Combat } from './combat';
import { GAIT } from './clips';

/** Something the camera can lock on to: where it stands, and whether it still fights. */
export interface LockTarget {
  readonly pos: THREE.Vector3;
  readonly alive: boolean;
}

const LOCK_FIND = 15; // finds a target this close (metres)
const LOCK_KEEP = 20; // lets go beyond this
const _lockAt = new THREE.Vector3();

// Moving the hero and the camera that follows behind his shoulder.

const RADIUS = 0.38;

export class Player {
  pos = START.clone();
  vel = new THREE.Vector2();
  facing = Math.PI; // turned to face -z, across the ravine
  speed = 0;
  /** Sword drawn or sheathed. */
  armed = true;
  readonly combat = new Combat();
  /** Camera shake, metres; set by hits and fades by itself. */
  shake = 0;
  /** Health. At nothing he falls, and gets up again at the start. */
  hp = 100;
  readonly maxHp = 100;
  alive = true;
  /** Seconds since he fell. */
  private deadFor = 0;
  /** Set for one frame when he gets up again (the world resets with him). */
  respawned = false;
  /** Rises when he is struck, for a moment (the screen edge flashes red). */
  hurtFlash = 0;
  /** Pushed back by a blow (metres per second, world x/z). */
  private knock = new THREE.Vector2();
  private fall = 0;
  private atkSerial = 0;
  private atkFacing = 0;
  /** Turning into a roll: how far the body still is from the way he rolls, and for how long. */
  private turnLag = 0;
  private turnT = 1;
  /** The attack clip travel already applied to the hero (for the attack numbered travelSerial). */
  private travelSerial = -1;
  private travelAt = 0;

  /** Who can be locked on to (the enemies), and who is, if anyone. */
  lockables: LockTarget[] = [];
  locked: LockTarget | null = null;
  private lookAt = new THREE.Vector3();
  private lookSmooth = new THREE.Vector3();
  private lookFirst = true;
  private shoulder = 0.42;
  yaw = 0; // camera: 0 looks towards -z
  pitch = 0.16;
  private camDist = 3.7;
  private camPos = new THREE.Vector3();
  private smoothY = 0;
  private first = true;

  constructor(
    private camera: THREE.PerspectiveCamera,
    private hero: THREE.Object3D,
    private heroAnim: Hero | null,
  ) {
    this.pos.y = heightAt(this.pos.x, this.pos.z);
    this.smoothY = this.pos.y;
    if (heroAnim) heroAnim.combat = this.combat;
  }

  get heroAnimation() {
    return this.heroAnim;
  }

  /** Put the real hero in place of the stand-in once it has loaded. */
  swapHero(obj: THREE.Object3D, anim: Hero) {
    this.hero.parent?.add(obj);
    this.hero.removeFromParent();
    this.hero = obj;
    this.heroAnim = anim;
    anim.combat = this.combat;
  }

  /**
   * A blow from `from` (world position). Mid-roll nothing lands. Returns
   * true if it hurt him.
   */
  /** Step out of another body standing at (x, z), to `gap` centre to centre. */
  keepFrom(x: number, z: number, gap: number) {
    const dx = this.pos.x - x;
    const dz = this.pos.z - z;
    const d = Math.hypot(dx, dz);
    if (d >= gap) return;
    // Exactly on top: out the way he faces back.
    const ux = d > 1e-4 ? dx / d : -Math.sin(this.facing);
    const uz = d > 1e-4 ? dz / d : -Math.cos(this.facing);
    const next = { x: x + ux * gap, z: z + uz * gap };
    colliders.resolve(next, RADIUS);
    this.pos.set(next.x, heightAt(next.x, next.z), next.z);
    this.hero.position.x = next.x;
    this.hero.position.z = next.z;
  }

  /**
   * How far to step in (metres) so a fist swung along `dir` reaches an
   * enemy in front: the nearest live one within 2.4 m and 50 degrees of it,
   * brought to 1.1 m (never past the bodies' gap).
   */
  private stepIn(dir: number) {
    const fx = Math.sin(dir);
    const fz = Math.cos(dir);
    let best = Infinity;
    for (const t of this.lockables) {
      if (!t.alive) continue;
      const dx = t.pos.x - this.pos.x;
      const dz = t.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 2.4 && d > 1e-3 && (dx * fx + dz * fz) / d > 0.64) best = Math.min(best, d);
    }
    return best === Infinity ? 0 : THREE.MathUtils.clamp(best - 1.1, 0, 0.9);
  }

  /**
   * The target to lock on to: the nearest live one in reach, favouring
   * the ones in front of the camera (one behind counts as twice as far).
   */
  private findTarget(): LockTarget | null {
    let best: LockTarget | null = null;
    let bestScore = Infinity;
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    for (const t of this.lockables) {
      if (!t.alive) continue;
      const dx = t.pos.x - this.pos.x;
      const dz = t.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > LOCK_FIND) continue;
      const ahead = d > 1e-3 ? (dx * fx + dz * fz) / d : 1;
      const score = d * (ahead > 0.3 ? 1 : 2);
      if (score < bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return best;
  }

  hurt(damage: number, from: THREE.Vector3): boolean {
    if (!this.alive || this.combat.invulnerable) return false;
    this.hp = Math.max(0, this.hp - damage);
    this.hurtFlash = 1;
    this.shake = 0.12;
    const dx = this.pos.x - from.x;
    const dz = this.pos.z - from.z;
    const d = Math.hypot(dx, dz) || 1;
    this.knock.set((dx / d) * 3.2, (dz / d) * 3.2);
    // A blow breaks his own swing.
    if (this.combat.attack && !this.combat.attack.dodge) this.combat.current = -1;
    if (this.hp <= 0) {
      this.alive = false;
      this.deadFor = 0;
      this.combat.current = -1;
    }
    return true;
  }

  /** Up again at the start, whole. */
  private rise() {
    this.alive = true;
    this.hp = this.maxHp;
    this.combat.stamina = this.combat.staminaMax;
    this.pos.set(START.x, heightAt(START.x, START.z), START.z);
    this.smoothY = this.pos.y;
    this.vel.set(0, 0);
    this.knock.set(0, 0);
    this.facing = Math.PI;
    this.yaw = 0;
    this.respawned = true;
  }

  update(dt: number, input: Input) {
    // Look.
    const look = input.consumeLook();
    const sens = input.touch ? 0.0042 : 0.0026;
    // Lock on (or off).
    if (input.consumeLock()) this.locked = this.locked ? null : this.findTarget();
    const lt = this.locked;
    if (lt && (!lt.alive || !this.alive || Math.hypot(lt.pos.x - this.pos.x, lt.pos.z - this.pos.z) > LOCK_KEEP)) this.locked = null;
    if (this.locked) {
      // The camera swings round behind him to keep the target in view,
      // looking a little down at the two of them.
      const tx = this.locked.pos.x - this.pos.x;
      const tz = this.locked.pos.z - this.pos.z;
      let d = Math.atan2(-tx, -tz) - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * Math.min(1, 8 * dt);
      this.pitch += (0.3 - this.pitch) * Math.min(1, 5 * dt);
    } else {
      this.yaw -= look.x * sens;
      this.pitch = THREE.MathUtils.clamp(this.pitch + look.y * sens, -0.35, 1.0);
    }

    // Move relative to where the camera looks.
    input.poll();
    this.respawned = false;
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.5);
    if (!this.alive) {
      // Down: no control until he rises at the start again.
      input.move.x = input.move.y = 0;
      input.run = false;
      input.consumeToggle();
      this.deadFor += dt;
      if (this.deadFor > 4) this.rise();
    }
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    const wx = rx * input.move.x + fx * input.move.y;
    const wz = rz * input.move.x + fz * input.move.y;
    const amount = Math.min(Math.hypot(input.move.x, input.move.y), 1);
    // Attacks.
    const c = this.combat;
    // No attacks while the sword is going on or off the back.
    const sheathing = !!this.heroAnim?.sheathing;
    const press = sheathing || !this.alive ? (input.consumeAttack(), null) : input.consumeAttack();
    // Draw or sheathe (not mid-swing). With the sword sheathed he fights with his fists.
    if (input.consumeToggle() && !c.attack && !sheathing) this.armed = !this.armed;
    c.unarmed = !this.armed;
    c.running = input.run && this.speed > (GAIT.plain.walk + GAIT.sword.run) / 2;
    c.update(dt, press);
    if (c.serial !== this.atkSerial) {
      this.atkSerial = c.serial;
      // Swing the way the stick or keys point; standing still, the way the
      // camera looks. Locked on, always at the target.
      this.atkFacing = this.locked
        ? Math.atan2(this.locked.pos.x - this.pos.x, this.locked.pos.z - this.pos.z)
        : amount > 0.15 ? Math.atan2(wx, wz) : Math.atan2(fx, fz);
      // A punch steps in on an enemy just out of a fist's reach.
      if (c.attack?.unarmed) c.reach = this.stepIn(this.atkFacing);
      // A roll goes the way the stick points (standing still, straight on),
      // and moves that way at once; the body whips round over a few frames.
      if (c.attack?.dodge) {
        const shown = this.hero.rotation.y;
        this.facing = this.atkFacing = amount > 0.15 ? Math.atan2(wx, wz) : this.facing;
        const d = shown - this.facing;
        this.turnLag = Math.atan2(Math.sin(d), Math.cos(d));
        this.turnT = 0;
      }
    }
    const busy = c.busy;
    const g = this.armed ? GAIT.sword : GAIT.plain;
    const target = busy ? 0 : amount * (input.run ? g.run : g.walk * (input.touch ? 1.15 : 1));
    const len = Math.hypot(wx, wz) || 1;
    const tvx = (wx / len) * target;
    const tvz = (wz / len) * target;
    // Quick to start, a little weight when stopping.
    const accel = busy ? 14 : target > this.vel.length() ? 9 : 7;
    this.vel.x += (tvx - this.vel.x) * Math.min(1, accel * dt);
    this.vel.y += (tvz - this.vel.y) * Math.min(1, accel * dt);
    this.speed = this.vel.length();

    // The swing carries the body forward a step, and an attack clip that
    // leaps on carries the hero with it.
    let lunge = c.lungeSpeed();
    const a = c.attack;
    if (a?.clip && this.heroAnim && dt > 0) {
      const now = this.heroAnim.attackTravel(a, c.t);
      const was = c.serial === this.travelSerial ? this.travelAt : 0;
      lunge += (now - was) / dt;
      this.travelSerial = c.serial;
      this.travelAt = now;
    }
    const next = {
      x: this.pos.x + (this.vel.x + Math.sin(this.facing) * lunge + this.knock.x) * dt,
      z: this.pos.z + (this.vel.y + Math.cos(this.facing) * lunge + this.knock.y) * dt,
    };
    colliders.resolve(next, RADIUS);
    // Keep inside the walkable world.
    const lim = WALK_LIMIT;
    next.x = THREE.MathUtils.clamp(next.x, -lim, lim);
    next.z = THREE.MathUtils.clamp(next.z, -lim, lim);
    // Too steep to climb: slide back.
    const hNow = heightAt(this.pos.x, this.pos.z);
    const hNext = heightAt(next.x, next.z);
    const step = Math.hypot(next.x - this.pos.x, next.z - this.pos.z) || 1e-6;
    if ((hNext - hNow) / step > 1.4) {
      next.x = this.pos.x;
      next.z = this.pos.z;
      this.vel.multiplyScalar(0.2);
    }
    this.pos.x = next.x;
    this.pos.z = next.z;
    this.pos.y = heightAt(this.pos.x, this.pos.z);
    this.smoothY += (this.pos.y - this.smoothY) * Math.min(1, 14 * dt);

    // Turn to face the way he walks.
    if (busy || (c.attack && this.speed < 0.15)) {
      // Turn quickly into the swing during its first moments, then hold.
      let d = this.atkFacing - this.facing;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.facing += d * Math.min(1, (c.t < 0.2 ? 20 : 4) * dt);
    } else if (this.speed > 0.15) {
      const want = Math.atan2(this.vel.x, this.vel.y);
      let d = want - this.facing;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.facing += d * Math.min(1, 10 * dt);
    } else if (this.locked && this.alive) {
      // Standing, locked on: square up to the target.
      let d = Math.atan2(this.locked.pos.x - this.pos.x, this.locked.pos.z - this.pos.z) - this.facing;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.facing += d * Math.min(1, 8 * dt);
    }
    this.hero.position.set(this.pos.x, this.smoothY, this.pos.z);
    this.turnT = Math.min(1, this.turnT + dt / 0.13);
    this.hero.rotation.y = this.facing + this.turnLag * (1 - THREE.MathUtils.smoothstep(this.turnT, 0, 1));
    this.knock.multiplyScalar(Math.exp(-dt * 7));
    // Fallen: he topples backwards over his heels.
    // (Only if the fall clip did not load: it plays the real fall.)
    this.fall = this.alive || this.heroAnim?.canDie ? 0 : Math.min(1, this.fall + dt * 1.6);
    this.hero.rotation.order = 'YXZ';
    this.hero.rotation.x = -1.42 * this.fall * this.fall;
    if (this.heroAnim) this.heroAnim.dying = this.alive ? -1 : this.deadFor;
    // The legs stand in a fighting stance while swinging, rather than walking.
    if (this.heroAnim) this.heroAnim.armed = this.armed;
    this.heroAnim?.update(dt, busy ? 0 : this.speed);

    this.updateCamera(dt);
  }

  private updateCamera(dt: number) {
    const head = new THREE.Vector3(this.pos.x, this.smoothY + 1.55, this.pos.z);
    const cp = Math.cos(this.pitch);
    const back = new THREE.Vector3(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp);
    // Over the right shoulder.
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    // Locked on, further over the shoulder: he stands left of the frame and
    // the target shows past him.
    this.shoulder += ((this.locked ? 0.85 : 0.42) - this.shoulder) * Math.min(1, 4 * dt);
    const pivot = head.clone().addScaledVector(right, this.shoulder);
    const want = pivot.clone().addScaledVector(back, this.camDist);
    // Never under the ground: pull in towards the pivot if needed.
    for (let i = 0; i < 6; i++) {
      const g = heightAt(want.x, want.z) + 0.35;
      if (want.y >= g) break;
      want.lerp(pivot, 0.25);
      want.y = Math.max(want.y, g);
    }
    if (this.first) {
      this.camPos.copy(want);
      this.first = false;
    } else {
      this.camPos.lerp(want, Math.min(1, 18 * dt));
    }
    this.camera.position.copy(this.camPos);
    if (this.shake > 0.0005) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake *= Math.exp(-dt * 18);
    }
    if (this.locked) {
      // Locked on: look between the two, so both are in the frame and he
      // does not stand in the way of the target.
      const t = this.locked.pos;
      this.lookAt.set(pivot.x, pivot.y - 0.1, pivot.z).lerp(_lockAt.set(t.x, t.y + 1.1, t.z), 0.5);
    } else this.lookAt.set(pivot.x, pivot.y - 0.1, pivot.z);
    this.lookSmooth.lerp(this.lookAt, this.lookFirst ? 1 : Math.min(1, 10 * dt));
    this.lookFirst = false;
    this.camera.lookAt(this.lookSmooth);
  }
}
