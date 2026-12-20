// Sword attacks: what each swing looks like (key poses for the sword hand),
// when it can hit, how far it carries the body forward, what it costs, and
// the timing rules that chain light swings into a combo.
//
// Character space: x is the hero's left, y up, z forward (the hero faces +z;
// his right hand is on the -x side).

export interface AttackKey {
  /** Seconds from the start of the attack. */
  t: number;
  /** Where the sword fist is, in character space (metres; ground is y=0). */
  fist: [number, number, number];
  /** Blade angle in the swing plane, degrees: 0 points straight ahead. */
  a: number;
  /** Upper body turn, degrees (positive turns to his left). */
  yaw: number;
  /** Upper body lean, degrees (positive leans forward). */
  lean: number;
  /**
   * Blade direction (character space), for swings that leave a single plane,
   * such as one carried round over the head. Used instead of `a`.
   */
  dir?: [number, number, number];
}

export interface AttackDef {
  name: string;
  heavy: boolean;
  dur: number;
  /** Swing plane: blade direction = cos(a)·ahead + sin(a)·side. */
  ahead: [number, number, number];
  side: [number, number, number];
  /** Which way the edge faces (+1 or -1), so the wrist turns the short way. */
  edge: 1 | -1;
  keys: AttackKey[];
  /** The blade can hit between these times. */
  hit: [number, number];
  /** Step forward: from, to (seconds) and distance (metres). */
  lunge: [number, number, number];
  cost: number;
  damage: number;
  /** A light swing pressed after this time chains into `next`. */
  chainAt: number;
  next: number;
  /** Second hand joins the grip. */
  twoHand: boolean;
  /** Elbows kept forward (two-handed overhead) rather than out to the side. */
  elbowsForward?: boolean;
  /** Legs opened out into a wide stance, degrees each side. */
  wide?: number;
  /** How low the hips sink (metres) at the moment of the strike. */
  drop: number;
  /** Foot steps: the foot moves during t0..t1 to `to` metres ahead of the hips (where the hips are at t1). */
  steps: { foot: 'Left' | 'Right'; t0: number; t1: number; to: number; lift: number }[];
}

const n3 = (x: number, y: number, z: number): [number, number, number] => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};

export const ATTACKS: AttackDef[] = [
  {
    // Light 1: a full forehand cut. The sword goes back over the right
    // shoulder, comes round through the front and finishes low on the left.
    // A long sword is heavy: the windup takes its time, then a half step in.
    name: 'light-1',
    heavy: false,
    dur: 0.98,
    ahead: [0, 0, 1],
    side: n3(-0.75, 0.66, 0),
    edge: 1,
    keys: [
      { t: 0.27, fist: [-0.3, 1.5, -0.1], a: 150, yaw: -40, lean: -4 },
      { t: 0.45, fist: [-0.1, 1.25, 0.48], a: 0, yaw: 5, lean: 10 },
      { t: 0.57, fist: [0.2, 0.96, 0.3], a: -102, yaw: 38, lean: 14 },
      { t: 0.72, fist: [0.15, 0.99, 0.27], a: -94, yaw: 32, lean: 11 },
    ],
    hit: [0.35, 0.55],
    lunge: [0.3, 0.5, 0.3],
    steps: [
      { foot: 'Left', t0: 0.3, t1: 0.5, to: 0.2, lift: 0.07 },
      { foot: 'Right', t0: 0.54, t1: 0.74, to: -0.15, lift: 0.05 },
    ],
    cost: 18,
    damage: 12,
    chainAt: 0.52,
    next: 1,
    twoHand: false,
    drop: 0.04,
  },
  {
    // Light 2: the full backhand on the way back: from low on the left,
    // round through the front, up to high on the right.
    name: 'light-2',
    heavy: false,
    dur: 0.98,
    ahead: [0, 0, 1],
    side: n3(0.8, -0.35, 0),
    edge: -1,
    keys: [
      { t: 0.25, fist: [0.2, 1.0, 0.12], a: 150, yaw: 40, lean: 10 },
      { t: 0.43, fist: [-0.08, 1.24, 0.5], a: 0, yaw: 0, lean: 8 },
      { t: 0.55, fist: [-0.36, 1.44, 0.16], a: -110, yaw: -38, lean: 2 },
      { t: 0.7, fist: [-0.33, 1.4, 0.15], a: -100, yaw: -32, lean: 2 },
    ],
    hit: [0.33, 0.53],
    lunge: [0.28, 0.48, 0.3],
    steps: [
      { foot: 'Left', t0: 0.28, t1: 0.48, to: 0.2, lift: 0.07 },
      { foot: 'Right', t0: 0.52, t1: 0.72, to: -0.15, lift: 0.05 },
    ],
    cost: 18,
    damage: 12,
    chainAt: 0.52,
    next: 0,
    twoHand: false,
    drop: 0.04,
  },
  {
    // Heavy: from the low guard the blade comes up in front of the face, is
    // taken back to the right shoulder and coiled above the right side of
    // the head, blade level behind it pointing left, body turned away. A long
    // breath there; then it drops back over the right shoulder and comes
    // straight over the top in a forward blow, with a full step through.
    name: 'heavy',
    heavy: true,
    dur: 1.8,
    ahead: [0, 0, 1],
    side: [0, 1, 0],
    edge: 1,
    keys: [
      // Low guard: hands at the belt, blade up and out to the left.
      { t: 0.2, fist: [0.0, 1.0, 0.3], a: 0, dir: n3(0.4, 0.6, 0.7), yaw: 0, lean: 4 },
      // Blade raised upright in front of the face.
      { t: 0.38, fist: [-0.04, 1.32, 0.3], a: 0, dir: n3(0.0, 1, 0.1), yaw: -5, lean: 0 },
      // Hands to the right shoulder, blade up and back over it.
      { t: 0.49, fist: [-0.18, 1.55, 0.12], a: 0, dir: n3(-0.2, 0.8, -0.55), yaw: -15, lean: -2 },
      // Coiled: hands above the right side of the head, blade level behind it pointing left.
      // (The coil keeps drifting a little further back: a breath, not a stop.)
      { t: 0.7, fist: [-0.12, 1.78, 0.02], a: 0, dir: n3(0.85, 0.15, -0.5), yaw: -27, lean: -6 },
      { t: 0.86, fist: [-0.13, 1.81, -0.01], a: 0, dir: n3(0.9, 0.22, -0.38), yaw: -31, lean: -8 },
      // Then one unbroken, gathering swing: the blade rises up and over the
      // top, hands driving forward...
      { t: 1.04, fist: [-0.09, 1.56, 0.34], a: 0, dir: n3(-0.1, 0.97, 0.2), yaw: -6, lean: 10 },
      // ...the blow: arms out, blade level ahead.
      { t: 1.14, fist: [-0.04, 1.22, 0.62], a: 0, dir: n3(-0.04, 0.05, 1), yaw: 0, lean: 22 },
      // Follows through a little below level, and holds.
      { t: 1.28, fist: [-0.03, 1.1, 0.58], a: 0, dir: n3(0.0, -0.3, 0.95), yaw: 2, lean: 26 },
      { t: 1.5, fist: [-0.03, 1.1, 0.55], a: 0, dir: n3(0.0, -0.32, 0.95), yaw: 2, lean: 22 },
    ],
    hit: [1.04, 1.28],
    lunge: [1.0, 1.22, 0.6],
    steps: [
      // Settle into a wide stance, left foot a little forward.
      { foot: 'Left', t0: 0.08, t1: 0.3, to: 0.16, lift: 0.05 },
      // Full step through with the right as the blow comes forward.
      { foot: 'Right', t0: 1.0, t1: 1.22, to: 0.32, lift: 0.1 },
      // The back foot follows.
      { foot: 'Left', t0: 1.3, t1: 1.55, to: -0.14, lift: 0.06 },
    ],
    cost: 34,
    damage: 30,
    chainAt: 1.55,
    next: 0,
    twoHand: true,
    wide: 12,
    drop: 0.16,
  },
];

const HEAVY = 2;
const STAMINA_MAX = 100;
/** Stamina comes back this fast (per second), after a short pause. */
const REGEN = 38;
const REGEN_DELAY = 0.7;

export type Press = 'light' | 'heavy' | null;

export class Combat {
  /** Index into ATTACKS of the swing under way, or -1. */
  current = -1;
  /** Seconds into the current attack. */
  t = 0;
  /** Counts up with every attack started, so the hero can tell a new one began. */
  serial = 0;
  stamina = STAMINA_MAX;
  readonly staminaMax = STAMINA_MAX;
  /** A press that came a little early, kept for the moment it can be used. */
  private buffered: Press = null;
  private bufferAge = 0;
  private sinceSpend = 99;
  /** Set to the attack index when its blade first connects; one hit per swing. */
  hitDone = false;

  get attack(): AttackDef | null {
    return this.current >= 0 ? ATTACKS[this.current] : null;
  }

  /** True while the hero is committed to a swing (cannot walk or turn freely). */
  get busy(): boolean {
    const a = this.attack;
    return !!a && this.t < a.dur - 0.12;
  }

  update(dt: number, press: Press) {
    if (press) {
      this.buffered = press;
      this.bufferAge = 0;
    } else if (this.buffered) {
      this.bufferAge += dt;
      // Remember an early press for a short while only.
      if (this.bufferAge > 0.45) this.buffered = null;
    }

    const a = this.attack;
    if (a) {
      this.t += dt;
      if (this.t >= a.dur) this.current = -1;
    }

    // Start the next swing if one is wanted and allowed now.
    if (this.buffered) {
      const cur = this.attack;
      const heavy = this.buffered === 'heavy';
      let next = -1;
      if (!cur) next = heavy ? HEAVY : 0;
      else if (this.t >= cur.chainAt) next = heavy ? HEAVY : cur.heavy ? 0 : cur.next;
      if (next >= 0 && this.stamina > 0) {
        this.start(next);
        this.buffered = null;
      }
    }

    this.sinceSpend += dt;
    if (this.sinceSpend > REGEN_DELAY && !this.busy) this.stamina = Math.min(STAMINA_MAX, this.stamina + REGEN * dt);
  }

  private start(i: number) {
    this.current = i;
    this.t = 0;
    this.serial++;
    this.hitDone = false;
    // As in the genre: you can swing with a little stamina left, going below zero.
    this.stamina = Math.max(-20, this.stamina - ATTACKS[i].cost);
    this.sinceSpend = 0;
  }

  /** Forward speed (m/s) the swing carries the body at this moment. */
  lungeSpeed(): number {
    const a = this.attack;
    if (!a) return 0;
    const [t0, t1, d] = a.lunge;
    if (this.t < t0 || this.t > t1) return 0;
    const u = (this.t - t0) / (t1 - t0);
    // A bell-shaped push whose area is exactly d.
    return ((d / (t1 - t0)) * (1 - Math.cos(u * Math.PI * 2))) as number;
  }

  get canHit(): boolean {
    const a = this.attack;
    return !!a && !this.hitDone && this.t >= a.hit[0] && this.t <= a.hit[1];
  }
}

/** Evaluate an attack's key poses at time t (smooth, through every key). */
export function sampleAttack(a: AttackDef, t: number, out: { fist: number[]; a: number; yaw: number; lean: number; dir?: number[] | undefined }) {
  const k = a.keys;
  if (t <= k[0].t) return copyKey(k[0], out);
  if (t >= k[k.length - 1].t) return copyKey(k[k.length - 1], out);
  let i = 0;
  while (i < k.length - 2 && t > k[i + 1].t) i++;
  const k0 = k[Math.max(0, i - 1)];
  const k1 = k[i];
  const k2 = k[i + 1];
  const k3 = k[Math.min(k.length - 1, i + 2)];
  const h = k2.t - k1.t;
  const u = (t - k1.t) / h;
  // Cubic Hermite with tangents from the neighbouring keys (Catmull-Rom for
  // uneven spacing); the first and last keys are held still.
  const tan = (pa: number, pb: number, ta: number, tb: number) => (tb > ta ? ((pb - pa) / (tb - ta)) * h : 0);
  const f = (v0: number, v1: number, v2: number, v3: number) => {
    // The first key is passed through, not stopped at (the swing blends in
    // from the stance around it), so leave it already moving.
    const m1 = i === 0 ? (v2 - v1) * 0.5 : tan(v0, v2, k0.t, k2.t);
    const m2 = i + 1 === k.length - 1 ? 0 : tan(v1, v3, k1.t, k3.t);
    const u2 = u * u;
    const u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * v1 + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * v2 + (u3 - u2) * m2;
  };
  for (let j = 0; j < 3; j++) out.fist[j] = f(k0.fist[j], k1.fist[j], k2.fist[j], k3.fist[j]);
  out.a = f(k0.a, k1.a, k2.a, k3.a);
  out.yaw = f(k0.yaw, k1.yaw, k2.yaw, k3.yaw);
  out.lean = f(k0.lean, k1.lean, k2.lean, k3.lean);
  if (k1.dir && k2.dir) {
    const d0 = k0.dir ?? k1.dir;
    const d3 = k3.dir ?? k2.dir;
    out.dir ??= [0, 0, 0];
    for (let j = 0; j < 3; j++) out.dir[j] = f(d0[j], k1.dir[j], k2.dir[j], d3[j]);
  } else out.dir = undefined;
  return out;
}

function copyKey(k: AttackKey, out: { fist: number[]; a: number; yaw: number; lean: number; dir?: number[] | undefined }) {
  out.dir = k.dir ? [...k.dir] : undefined;
  out.fist[0] = k.fist[0];
  out.fist[1] = k.fist[1];
  out.fist[2] = k.fist[2];
  out.a = k.a;
  out.yaw = k.yaw;
  out.lean = k.lean;
  return out;
}

/** How far the attack's step has carried the body forward by time t (metres). */
export function travelAt(a: AttackDef, t: number): number {
  const [t0, t1, d] = a.lunge;
  const u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
  return d * (u - Math.sin(u * Math.PI * 2) / (Math.PI * 2));
}
