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
  /** How low the hips sink (metres) at the moment of the strike. */
  drop: number;
}

const n3 = (x: number, y: number, z: number): [number, number, number] => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};

export const ATTACKS: AttackDef[] = [
  {
    // Light 1: a forehand cut from high on his right, down across to low left.
    name: 'light-1',
    heavy: false,
    dur: 0.66,
    ahead: [0, 0, 1],
    side: n3(-0.75, 0.66, 0),
    edge: 1,
    keys: [
      { t: 0.15, fist: [-0.3, 1.47, 0.02], a: 112, yaw: -28, lean: -2 },
      { t: 0.27, fist: [-0.1, 1.25, 0.46], a: 0, yaw: 4, lean: 8 },
      { t: 0.36, fist: [0.13, 0.98, 0.34], a: -72, yaw: 26, lean: 12 },
      { t: 0.48, fist: [0.06, 1.0, 0.3], a: -62, yaw: 20, lean: 9 },
    ],
    hit: [0.19, 0.34],
    lunge: [0.14, 0.32, 0.32],
    cost: 18,
    damage: 12,
    chainAt: 0.3,
    next: 1,
    twoHand: false,
    drop: 0.03,
  },
  {
    // Light 2: a backhand cut, low left to high right, coming back across.
    name: 'light-2',
    heavy: false,
    dur: 0.66,
    ahead: [0, 0, 1],
    side: n3(0.8, -0.35, 0),
    edge: -1,
    keys: [
      { t: 0.13, fist: [0.16, 1.05, 0.22], a: 108, yaw: 30, lean: 8 },
      { t: 0.25, fist: [-0.08, 1.24, 0.5], a: 0, yaw: 0, lean: 8 },
      { t: 0.34, fist: [-0.34, 1.38, 0.24], a: -78, yaw: -26, lean: 4 },
      { t: 0.46, fist: [-0.3, 1.3, 0.22], a: -70, yaw: -20, lean: 3 },
    ],
    hit: [0.17, 0.32],
    lunge: [0.12, 0.3, 0.3],
    cost: 18,
    damage: 12,
    chainAt: 0.28,
    next: 0,
    twoHand: false,
    drop: 0.03,
  },
  {
    // Heavy: both hands, raised high behind the head, brought straight down.
    name: 'heavy',
    heavy: true,
    dur: 1.28,
    ahead: [0, 0, 1],
    side: [0, 1, 0],
    edge: 1,
    keys: [
      { t: 0.42, fist: [-0.07, 1.74, -0.02], a: 150, yaw: -12, lean: -8 },
      { t: 0.56, fist: [-0.07, 1.78, -0.05], a: 160, yaw: -14, lean: -10 },
      { t: 0.7, fist: [-0.05, 1.2, 0.52], a: 2, yaw: 0, lean: 20 },
      { t: 0.8, fist: [-0.04, 0.86, 0.48], a: -48, yaw: 2, lean: 26 },
      { t: 1.0, fist: [-0.05, 0.9, 0.44], a: -44, yaw: 2, lean: 22 },
    ],
    hit: [0.6, 0.8],
    lunge: [0.56, 0.74, 0.45],
    cost: 34,
    damage: 30,
    chainAt: 0.98,
    next: 0,
    twoHand: true,
    drop: 0.08,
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
export function sampleAttack(a: AttackDef, t: number, out: { fist: number[]; a: number; yaw: number; lean: number }) {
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
    const m1 = i === 0 ? 0 : tan(v0, v2, k0.t, k2.t);
    const m2 = i + 1 === k.length - 1 ? 0 : tan(v1, v3, k1.t, k3.t);
    const u2 = u * u;
    const u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * v1 + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * v2 + (u3 - u2) * m2;
  };
  for (let j = 0; j < 3; j++) out.fist[j] = f(k0.fist[j], k1.fist[j], k2.fist[j], k3.fist[j]);
  out.a = f(k0.a, k1.a, k2.a, k3.a);
  out.yaw = f(k0.yaw, k1.yaw, k2.yaw, k3.yaw);
  out.lean = f(k0.lean, k1.lean, k2.lean, k3.lean);
  return out;
}

function copyKey(k: AttackKey, out: { fist: number[]; a: number; yaw: number; lean: number }) {
  out.fist[0] = k.fist[0];
  out.fist[1] = k.fist[1];
  out.fist[2] = k.fist[2];
  out.a = k.a;
  out.yaw = k.yaw;
  out.lean = k.lean;
  return out;
}
