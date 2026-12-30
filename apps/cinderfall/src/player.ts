import { unproven, worth, type Growth } from './growth';
import * as THREE from 'three';
import { heightAt, WALK_LIMIT, START } from './terrain';
import { colliders } from './collision';
import { GATE } from './route';
import type { Input } from './input';
import { DRINK, type Hero } from './hero';
import { Combat } from './combat';
import { GAIT } from './clips';

/** How the player likes the camera: metres behind, radians looking down, metres to his right. */
export interface View {
  dist: number;
  angle: number;
  side: number;
}
export const VIEW: Readonly<View> = { dist: 1.5, angle: (26 * Math.PI) / 180, side: 0.15 };

/** Something the camera can lock on to: where it stands, and whether it still fights. */
export interface LockTarget {
  readonly pos: THREE.Vector3;
  readonly alive: boolean;
  /** How big, against a man. */
  readonly size?: number;
}

const LOCK_FIND = 15; // finds a target this close (metres)
const LOCK_KEEP = 20; // lets go beyond this
/** On a phone the stick is nearly always at its edge, which means run: this close to the target he side-steps all the same. */
const LOCK_STRAFE = 4.5;
const BACK_PACE = 0.8; // backing away is slower
/** A roll goes the way the stick pointed when it was asked for: a direction let go this long before the press, or given this long after it, still counts (seconds). */
const AIM_BEFORE = 0.2;
const AIM_AFTER = 0.12;
const FLASKS = 4;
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
  maxHp = 100;
  alive = true;
  /** What he has grown to; `grow` puts it to use. */
  growth: Growth = unproven();
  /** His blows count this many times over. */
  might = 1;
  /** Health a draught gives. */
  private draught = worth('ember', 0);
  /** How the player likes it: look speed, up and down swapped, and whether blows shake the camera. */
  readonly likes = { look: 1, flip: false, shake: true };
  /** Draughts left in the flask; full again when he rises. */
  flasks = FLASKS;
  readonly maxFlasks = FLASKS;
  /** Seconds into drinking, or -1. */
  private drinkT = -1;
  /** Health still to come from the last draught. */
  private healing = 0;
  /** What just happened, for the sounds; read and emptied each frame. */
  readonly events: ('gulp' | 'heal' | 'no' | 'lock' | 'unlock')[] = [];
  /** Seconds since he fell. */
  private deadFor = 0;
  /** Set for one frame when he gets up again (the world resets with him). */
  respawned = false;
  /** Where he rises again. */
  checkpoint = { x: START.x, z: START.z, facing: Math.PI };
  /** Busy with something (lighting a fire, resting): no control for this many seconds, and nothing harms him. */
  hold = 0;
  /** Walking by himself to this spot (through the fog); nothing harms him. */
  walkTo: { x: number; z: number } | null = null;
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
  /** The last way the stick pointed (world angle), and how long ago. */
  private aim = 0;
  private aimAge = 99;
  /** The way he jumped. */
  private jumpDir = 0;
  /** How far the camera has gone up with him. */
  private camLift = 0;
  /** The way the roll asked for last should go (null: no direction given), and how long ago that was. */
  private rollAim: number | null = null;
  private rollAge = 99;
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
  pitch = VIEW.angle;
  readonly view: View = { ...VIEW };
  /** Seconds since he last turned the camera himself. */
  private sinceLook = 0;
  private camFar = 0;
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

  /** The nearest live enemy within `far` of him and roughly along `dir`. */
  private ahead(dir: number, far: number) {
    let best: LockTarget | null = null;
    let d0 = far;
    for (const t of this.lockables) {
      if (!t.alive) continue;
      const dx = t.pos.x - this.pos.x;
      const dz = t.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < d0 && d > 1e-3 && (dx * Math.sin(dir) + dz * Math.cos(dir)) / d > 0.77) {
        best = t;
        d0 = d;
      }
    }
    return best;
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

  /** Whether a blow from `from` meets his parry: in time, and from in front. */
  parries(from: THREE.Vector3): boolean {
    if (!this.alive || !this.combat.parrying) return false;
    const dx = from.x - this.pos.x;
    const dz = from.z - this.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    return (dx * Math.sin(this.facing) + dz * Math.cos(this.facing)) / d > 0.35;
  }

  hurt(damage: number, from: THREE.Vector3): boolean {
    if (!this.alive || this.combat.invulnerable || this.hold > 0 || this.walkTo) return false;
    this.hp = Math.max(0, this.hp - damage);
    this.hurtFlash = 1;
    this.shake = 0.12;
    const dx = this.pos.x - from.x;
    const dz = this.pos.z - from.z;
    const d = Math.hypot(dx, dz) || 1;
    this.knock.set((dx / d) * 3.2, (dz / d) * 3.2);
    // He reels: a blow breaks his own swing, and spills the flask from his
    // lips. (Not in the first moment of a roll: that carries on.)
    const roll = this.combat.attack?.dodge ? this.combat.attack.iframes : undefined;
    if (!roll || this.combat.t > roll[0]) this.combat.flinch();
    this.drinkT = -1;
    if (this.hp <= 0) {
      this.alive = false;
      this.deadFor = 0;
      this.combat.current = -1;
    }
    return true;
  }

  /** Whole again: health, breath and flask. */
  restore() {
    this.hp = this.maxHp;
    this.flasks = this.maxFlasks;
    this.healing = 0;
    this.combat.stamina = this.combat.staminaMax;
    this.combat.winded = false;
  }

  /** He has gained (or given back) a point. */
  grow(to: Growth) {
    this.growth = to;
    this.maxHp = worth('vigour', to.vigour);
    this.combat.staminaMax = worth('endurance', to.endurance);
    this.might = worth('strength', to.strength) / 100;
    this.draught = worth('ember', to.ember);
    this.hp = Math.min(this.hp, this.maxHp);
    this.combat.stamina = Math.min(this.combat.stamina, this.combat.staminaMax);
  }

  /** Up at the last fire, whole. */
  rise() {
    this.alive = true;
    this.restore();
    const at = this.checkpoint;
    this.walkTo = null;
    this.pos.set(at.x, heightAt(at.x, at.z), at.z);
    this.first = this.lookFirst = true;
    this.smoothY = this.pos.y;
    this.vel.set(0, 0);
    this.knock.set(0, 0);
    this.facing = at.facing;
    this.yaw = at.facing + Math.PI;
    this.respawned = true;
  }

  /** The flask: start a draught, and the health it gives once it is at his lips. */
  private drinkStep(dt: number, wanted: boolean, sheathing: boolean) {
    if (wanted && this.alive && this.drinkT < 0 && !this.combat.attack && !sheathing) {
      if (this.flasks > 0 && this.hp < this.maxHp) this.drinkT = 0;
      else this.events.push('no');
    }
    if (this.drinkT >= 0) {
      const was = this.drinkT;
      this.drinkT += dt;
      const past = (t: number) => was < t && this.drinkT >= t;
      if (past(DRINK.sip)) this.events.push('gulp');
      // Struck before this, he loses nothing but the time.
      if (past(DRINK.sip + 0.25)) {
        this.flasks--;
        this.healing = this.draught;
        this.events.push('heal');
      }
      if (this.drinkT >= DRINK.dur || !this.alive) this.drinkT = -1;
    }
    if (this.healing > 0 && this.alive) {
      const h = Math.min(this.healing, 90 * dt);
      this.healing -= h;
      this.hp = Math.min(this.maxHp, this.hp + h);
    }
  }

  /** A beaten enemy gives a draught back. */
  refill() {
    this.flasks = Math.min(this.maxFlasks, this.flasks + 1);
  }

  /** Roll towards `dir` from now; the body shown catches up over a few frames. */
  private turnInto(dir: number) {
    const d = this.hero.rotation.y - dir;
    if (Math.abs(Math.sin(dir - this.facing)) < 1e-3 && Math.cos(dir - this.facing) > 0 && this.turnT < 1) return;
    this.facing = this.atkFacing = dir;
    this.turnLag = Math.atan2(Math.sin(d), Math.cos(d));
    this.turnT = 0;
  }

  update(dt: number, input: Input) {
    // Look.
    const look = input.consumeLook();
    const sens = (input.touch ? 0.0042 : 0.0026) * this.likes.look;
    // Lock on (or off).
    if (input.consumeLock()) {
      this.locked = this.locked ? null : this.findTarget();
      this.events.push(this.locked ? 'lock' : 'unlock');
    }
    const lt = this.locked;
    if (lt && !lt.alive && this.alive) {
      // Down: on to the next one, if another is upon him.
      const next = this.findTarget();
      if (next && Math.hypot(next.pos.x - this.pos.x, next.pos.z - this.pos.z) < 7) this.locked = next;
      else this.locked = null;
    } else if (lt && (!lt.alive || !this.alive || Math.hypot(lt.pos.x - this.pos.x, lt.pos.z - this.pos.z) > LOCK_KEEP)) this.locked = null;
    if (this.locked) {
      // The camera swings round behind him to keep the target in view,
      // looking a little down at the two of them.
      const tx = this.locked.pos.x - this.pos.x;
      const tz = this.locked.pos.z - this.pos.z;
      let d = Math.atan2(-tx, -tz) - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * Math.min(1, 8 * dt);
      this.pitch += (this.view.angle + 0.06 - this.pitch) * Math.min(1, 5 * dt);
    } else {
      this.yaw -= look.x * sens;
      this.pitch = THREE.MathUtils.clamp(this.pitch + look.y * sens * (this.likes.flip ? -1 : 1), -0.35, 1.15);
      // Left alone while he goes along, it settles back to the angle the player chose.
      this.sinceLook = look.x || look.y ? 0 : this.sinceLook + dt;
      if (this.sinceLook > 1.5 && this.speed > 1) this.pitch += (this.view.angle - this.pitch) * Math.min(1, 1.2 * dt);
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
    this.hold = Math.max(0, this.hold - dt);
    if (this.hold > 0 || this.walkTo) {
      input.move.x = input.move.y = 0;
      input.run = false;
      input.consumeToggle();
      input.consumeAttack();
      input.consumeDrink();
    }
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    let wx = rx * input.move.x + fx * input.move.y;
    let wz = rz * input.move.x + fz * input.move.y;
    let amount = Math.min(Math.hypot(input.move.x, input.move.y), 1);
    if (this.walkTo) {
      wx = this.walkTo.x - this.pos.x;
      wz = this.walkTo.z - this.pos.z;
      const d = Math.hypot(wx, wz);
      amount = 1;
      if (d < 0.25) this.walkTo = null;
    }
    // Attacks.
    const c = this.combat;
    // No attacks while the sword is going on or off the back.
    const sheathing = !!this.heroAnim?.sheathing;
    this.drinkStep(dt, input.consumeDrink(), sheathing);
    const drinking = this.drinkT >= 0;
    const press = sheathing || drinking || !this.alive ? (input.consumeAttack(), null) : input.consumeAttack();
    // Draw or sheathe (not mid-swing). With the sword sheathed he fights with his fists.
    if (input.consumeToggle() && !c.attack && !sheathing && !drinking) this.armed = !this.armed;
    c.unarmed = !this.armed;
    // Eyes on the target he side-steps round it; at a run he goes where he runs.
    const strafe = !!this.locked && this.alive && (!input.run || c.winded || (input.touch && Math.hypot(this.locked.pos.x - this.pos.x, this.locked.pos.z - this.pos.z) < LOCK_STRAFE));
    const run = input.run && !strafe && !drinking && !c.winded;
    c.running = run && this.speed > (GAIT.plain.walk + GAIT.sword.run) / 2;
    // The way a roll goes is settled by the press, not by when it starts: it
    // may have to wait for a swing to end, with the stick let go by then.
    this.aimAge += dt;
    this.rollAge += dt;
    if (amount > 0.15) {
      this.aim = Math.atan2(wx, wz);
      this.aimAge = 0;
    }
    if (press === 'roll') {
      this.rollAim = this.aimAge < AIM_BEFORE ? this.aim : null;
      this.rollAge = 0;
    } else if (this.rollAge < AIM_AFTER && this.aimAge === 0) {
      // Button and stick together, the button a touch early.
      this.rollAim = this.aim;
      if (c.attack?.dodge && this.atkSerial === c.serial) this.turnInto(this.aim);
    }
    c.update(dt, press);
    if (c.serial !== this.atkSerial) {
      this.atkSerial = c.serial;
      // Swing the way the stick or keys point; standing still, the way the
      // camera looks. Locked on, always at the target.
      this.atkFacing = this.locked
        ? Math.atan2(this.locked.pos.x - this.pos.x, this.locked.pos.z - this.pos.z)
        : amount > 0.15 ? Math.atan2(wx, wz) : Math.atan2(fx, fz);
      // A punch steps in on an enemy just out of a fist's reach.
      if (c.attack?.strike) c.reach = this.stepIn(this.atkFacing);
      // A roll goes the way the stick points (standing still, straight on),
      // and moves that way at once; the body whips round over a few frames.
      if (c.attack?.flinch) this.atkFacing = this.facing;
      // A parry meets whoever is upon him.
      if (c.attack?.parry && !this.locked) {
        const near = this.lockables.find((e) => e.alive && Math.hypot(e.pos.x - this.pos.x, e.pos.z - this.pos.z) < 3.5);
        if (near) this.atkFacing = Math.atan2(near.pos.x - this.pos.x, near.pos.z - this.pos.z);
      }
      if (c.attack?.jump) {
        // Off the way the stick points; standing still, straight up.
        this.atkFacing = amount > 0.15 ? Math.atan2(wx, wz) : this.facing;
        c.drift = c.attack.name === 'jump' ? Math.min(1, amount) * 2.4 : 1.3;
        if (amount > 0.15 && !this.locked) this.turnInto(this.atkFacing);
        this.jumpDir = this.atkFacing;
      } else if (c.airborne) {
        // Struck from a jump: at whoever is in front of him, and down on him if he can be reached.
        const foe = this.locked ?? this.ahead(amount > 0.15 ? Math.atan2(wx, wz) : this.jumpDir, 5);
        this.atkFacing = foe ? Math.atan2(foe.pos.x - this.pos.x, foe.pos.z - this.pos.z) : this.jumpDir;
        if (foe && this.heroAnim) {
          const a = c.attack!;
          const far = Math.hypot(foe.pos.x - this.pos.x, foe.pos.z - this.pos.z) - 1.25 * Math.max(1, foe.size ?? 1);
          const time = a.hit[0] + 0.06;
          c.drift = THREE.MathUtils.clamp((far - this.heroAnim.attackTravel(a, time)) / time, 0, 4.2);
        }
      }
      if (c.attack?.dodge) {
        this.turnInto(this.rollAim ?? (amount > 0.15 ? this.aim : this.facing));
      }
    }
    const busy = c.busy;
    const g = this.armed ? GAIT.sword : GAIT.plain;
    const behind = strafe && amount > 0.15 && Math.cos(Math.atan2(wx, wz) - this.facing) < -0.3;
    const target = busy ? 0 : amount * (run ? g.run : g.walk * (drinking ? 0.55 : behind ? BACK_PACE : 1) * (c.winded ? 0.85 : 1));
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
    colliders.resolve(next, RADIUS, !!this.walkTo);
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
    } else if (strafe && this.locked) {
      // Locked on: square up to the target, whichever way he steps.
      let d = Math.atan2(this.locked.pos.x - this.pos.x, this.locked.pos.z - this.pos.z) - this.facing;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.facing += d * Math.min(1, 10 * dt);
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
    if (this.heroAnim) {
      this.heroAnim.armed = this.armed;
      this.heroAnim.drinking = this.drinkT;
      const m = Math.atan2(this.vel.x, this.vel.y) - this.facing;
      this.heroAnim.moveAngle = strafe && !busy && this.speed > 0.15 ? Math.atan2(Math.sin(m), Math.cos(m)) : 0;
    }
    this.heroAnim?.update(dt, busy ? 0 : this.speed);

    this.updateCamera(dt);
  }

  updateCamera(dt: number) {
    // In a jump it goes up with him and draws back, so the sword over his head stays in the picture.
    this.camLift += ((this.heroAnim?.lift ?? 0) - this.camLift) * Math.min(1, (this.heroAnim?.lift ? 14 : 6) * dt);
    const head = new THREE.Vector3(this.pos.x, this.smoothY + 1.55 + this.camLift * 0.9, this.pos.z);
    const cp = Math.cos(this.pitch);
    const back = new THREE.Vector3(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp);
    // Over the right shoulder.
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    // Locked on, further over the shoulder: he stands left of the frame and
    // the target shows past him.
    this.shoulder += (this.view.side + (this.locked ? (this.view.side < 0 ? -0.75 : 0.75) : 0) - this.shoulder) * Math.min(1, 4 * dt);
    const pivot = head.clone().addScaledVector(right, this.shoulder);
    // Further back from someone much bigger than he is, so he stays in the frame.
    const big = Math.max(0, (this.locked?.size ?? 1) - 1.1);
    this.camFar += (big * 4.5 - this.camFar) * Math.min(1, 2.5 * dt);
    const want = pivot.clone().addScaledVector(back, this.view.dist + this.camFar + this.camLift * 1.5);
    // Never under the ground: pull in towards the pivot if needed.
    for (let i = 0; i < 6; i++) {
      const g = heightAt(want.x, want.z) + 0.35;
      if (want.y >= g) break;
      want.lerp(pivot, 0.25);
      want.y = Math.max(want.y, g);
    }
    // Nor behind a wall: in front of it.
    want.lerp(pivot, 1 - Math.max(0.2, colliders.sight(pivot, want)));
    // In the boss's court with the fog shut behind him the camera stays in there too.
    if (colliders.gateShut && !this.walkTo) {
      const deep = (x: number, z: number) => (x - GATE.x) * GATE.nx + (z - GATE.z) * GATE.nz;
      const from = deep(pivot.x, pivot.z);
      const to = deep(want.x, want.z);
      const near = 0.9;
      if (Math.abs(this.pos.x - GATE.x) < 9 && Math.abs(this.pos.z - GATE.z) < 9 && from > 1 && to < near) want.lerp(pivot, 1 - (from - near) / (from - to));
    }
    if (this.first) {
      this.camPos.copy(want);
      this.first = false;
    } else {
      this.camPos.lerp(want, Math.min(1, 18 * dt));
    }
    this.camera.position.copy(this.camPos);
    if (!this.likes.shake) this.shake = 0;
    if (this.shake > 0.0005) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake *= Math.exp(-dt * 18);
    }
    if (this.locked) {
      // Locked on: look between the two, so both are in the frame and he
      // does not stand in the way of the target.
      const t = this.locked.pos;
      this.lookAt.set(pivot.x, pivot.y - 0.1, pivot.z).lerp(_lockAt.set(t.x, t.y + 1.1 * (this.locked.size ?? 1) ** 1.6, t.z), 0.5);
    } else this.lookAt.set(pivot.x, pivot.y - 0.1, pivot.z);
    this.lookSmooth.lerp(this.lookAt, this.lookFirst ? 1 : Math.min(1, 10 * dt));
    this.lookFirst = false;
    this.camera.lookAt(this.lookSmooth);
  }
}
