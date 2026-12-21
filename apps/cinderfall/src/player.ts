import * as THREE from 'three';
import { heightAt, WALK_LIMIT, START } from './terrain';
import { colliders } from './collision';
import type { Input } from './input';
import type { Hero } from './hero';
import { Combat } from './combat';
import { GAIT } from './clips';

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
  private atkSerial = 0;
  private atkFacing = 0;
  /** The attack clip travel already applied to the hero (for the attack numbered travelSerial). */
  private travelSerial = -1;
  private travelAt = 0;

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

  update(dt: number, input: Input) {
    // Look.
    const look = input.consumeLook();
    const sens = input.touch ? 0.0042 : 0.0026;
    this.yaw -= look.x * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch + look.y * sens, -0.35, 1.0);

    // Move relative to where the camera looks.
    input.poll();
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
    const press = sheathing ? (input.consumeAttack(), null) : input.consumeAttack();
    // Draw or sheathe (not mid-swing). With the sword sheathed he fights with his fists.
    if (input.consumeToggle() && !c.attack && !sheathing) this.armed = !this.armed;
    c.unarmed = !this.armed;
    c.running = input.run && this.speed > (GAIT.plain.walk + GAIT.sword.run) / 2;
    c.update(dt, press);
    if (c.serial !== this.atkSerial) {
      this.atkSerial = c.serial;
      // Swing the way the stick or keys point; standing still, the way the camera looks.
      this.atkFacing = amount > 0.15 ? Math.atan2(wx, wz) : Math.atan2(fx, fz);
      // A roll goes the way the stick points (standing still, straight on),
      // and turns him that way at once.
      if (c.attack?.dodge) this.facing = this.atkFacing = amount > 0.15 ? Math.atan2(wx, wz) : this.facing;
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
      x: this.pos.x + (this.vel.x + Math.sin(this.facing) * lunge) * dt,
      z: this.pos.z + (this.vel.y + Math.cos(this.facing) * lunge) * dt,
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
    }
    this.hero.position.set(this.pos.x, this.smoothY, this.pos.z);
    this.hero.rotation.y = this.facing;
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
    const pivot = head.clone().addScaledVector(right, 0.42);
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
    this.camera.lookAt(pivot.x, pivot.y - 0.1, pivot.z);
  }
}
